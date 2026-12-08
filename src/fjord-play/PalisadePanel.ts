import type { GameplaySession } from '../gameplay-lab/GameplaySession';
import { updateView } from '../gameplay-lab/updateView';
import type { SimulationCommand } from '../simulation/SimulationCore';
import { nextPalisadeId, palisadeQuote, palisadeSegmentId } from '../simulation/Fortifications';
import { inspectWork } from '../simulation/Mechanics';
import { personaAge } from '../simulation/PersonaAge';
import { palisadeSegments, type PalisadeLine, type PalisadeModule } from '../fortifications/PalisadeKit';
import type { Point2 } from '../world-generation/WorldBlueprint';
import type { PalisadePreview } from './PalisadeLayer';
import { isMobileLayout } from './MobileShell';
import { occupationLabel } from './FjordIcons';
import './mining.css';

const esc = (v: string) => v.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]!));
const layouts: { label: string; modules: PalisadeModule[] }[] = [
    { label: 'Two half walls and a gate', modules: ['half', 'gate', 'half'] },
    { label: 'Two full walls and a gate', modules: ['wall', 'gate', 'wall'] },
    { label: 'Two full walls', modules: ['wall', 'wall'] },
    { label: 'Full wall', modules: ['wall'] }, { label: 'Half wall', modules: ['half'] },
    { label: 'Gate', modules: ['gate'] },
];
const button = (action: string, label: string, disabled = false) =>
    '<button type="button" data-palisade="' + action + '"' + (disabled ? ' disabled' : '') + '>' + label + '</button>';

export class PalisadePanel {
    private root = document.createElement('section');
    private epoch = -1;
    private subject?: string;
    private segment?: string;
    private worker = '';
    private layout = 0;
    private heading = 0;
    private start?: Point2;
    private reason = '';
    private message = '';
    private pending = false;
    private choosing = false;
    private abort = new AbortController();
    constructor(host: HTMLElement, private session: GameplaySession,
        private preview: (preview?: PalisadePreview) => void,
        private focus: (point: Point2) => void,
        private commit: (commands: SimulationCommand[]) => Promise<void>) {
        this.root.className = 'fjord-mining fjord-palisades'; this.root.hidden = true;
        this.root.setAttribute('aria-label', 'Fortifications'); host.append(this.root);
        this.root.addEventListener('change', event => {
            const input = event.target as HTMLSelectElement;
            if (input.name === 'carpenter') this.worker = input.value;
            if (input.name === 'layout') this.layout = Number(input.value);
            this.message = ''; this.check();
        }, { signal: this.abort.signal });
        this.root.addEventListener('click', event => {
            const target = (event.target as Element).closest<HTMLButtonElement>('[data-palisade],[data-project]');
            if (!target || target.disabled || this.pending) return;
            if (target.dataset.project) return this.open(target.dataset.project);
            this.act(target.dataset.palisade!);
        }, { signal: this.abort.signal });
        this.root.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } },
            { signal: this.abort.signal });
    }
    get targeting() { return this.choosing && !this.root.hidden; }
    open(id?: string, segment?: string) {
        this.epoch = this.session.personalHistoryEpoch; this.root.hidden = false;
        this.subject = id; this.segment = segment; this.start = undefined; this.message = ''; this.reason = '';
        this.choosing = false; this.preview();
        const state = this.session.readSnapshot();
        const project = state.fortifications?.projects.find(p => p.id === id);
        if (project) {
            const sections = palisadeSegments(project.line);
            this.focus((sections.find(s => s.kind === 'gate') ?? sections[Math.floor(sections.length / 2)]).center);
        }
        const first = Object.values(state.personas).filter(p => p.deathWinter === null && personaAge(state, p.id) >= state.mechanics!.config.workAge);
        this.worker = project?.workerId ?? first.find(p => p.occupation === 'boatbuilder')?.id ?? first[0]?.id ?? '';
        this.refresh(); this.root.querySelector<HTMLButtonElement>('[data-palisade="close"]')?.focus();
    }
    close() { this.root.hidden = true; this.choosing = false; this.start = undefined; this.preview(); }
    choose(point: Point2) {
        const projects = this.session.readSnapshot().fortifications?.projects ?? [];
        const ends = projects.filter(p => p.status !== 'cancelled').flatMap(p => palisadeSegments(p.line).flatMap(s => [s.a, s.b]));
        const near = ends.map(p => ({ p, gap: Math.hypot(p.x - point.x, p.z - point.z) })).filter(e => e.gap < 1.25)
            .sort((a, b) => a.gap - b.gap)[0];
        this.start = near?.p ?? point; this.choosing = false; this.message = ''; this.check();
        const sections = palisadeSegments(this.line());
        this.focus((sections.find(s => s.kind === 'gate') ?? sections[Math.floor(sections.length / 2)]).center);
    }
    private line(): PalisadeLine { return { start: this.start ?? { x: 0, z: 0 }, heading: this.heading, modules: layouts[this.layout].modules }; }
    private check() {
        this.reason = '';
        if (this.start && !this.subject) {
            const line = this.line();
            try { this.session.palisadeOffer(line, this.worker); }
            catch (e) { this.reason = (e as Error).message; }
            this.preview({ line, valid: !this.reason });
        }
        this.refresh();
    }
    private send(commands: SimulationCommand[], success: (sameCampaign: boolean) => void) {
        this.pending = true; this.refresh(); const epoch = this.epoch;
        void this.commit(commands).then(() => { if (!this.root.hidden) success(epoch === this.session.personalHistoryEpoch); },
            e => { this.message = (e as Error).message; }).finally(() => { this.pending = false; this.refresh(); });
    }
    private act(action: string) {
        const state = this.session.readSnapshot(), project = state.fortifications?.projects.find(p => p.id === this.subject);
        if (action === 'close') return this.close();
        if (action === 'new') return this.open();
        if (action === 'edit') {
            this.start = undefined; this.reason = ''; this.message = ''; this.preview(); return this.refresh();
        }
        if (action === 'back') { this.choosing = false; this.message = ''; return this.refresh(); }
        if (action === 'assign') return this.send([{ type: 'AssignOccupation', personaId: this.worker, occupation: 'boatbuilder' }], same => { if (same) this.check(); });
        if (action === 'place') { this.choosing = true; this.message = 'Tap the ground to place the first post.'; return this.refresh(); }
        if (action === 'rotate') { this.heading = (this.heading + 1) % 8; this.message = ''; return this.check(); }
        if (action === 'suggest') {
            try { this.choose(this.session.suggestPalisade(this.line(), this.worker).start); }
            catch (e) { this.message = (e as Error).message; this.refresh(); }
            return;
        }
        if (action === 'build' && this.start && state.residentPresence) {
            const id = nextPalisadeId(state);
            return this.send([{ type: 'CommissionPalisade', projectId: id, workerId: this.worker, line: this.line(),
                worldId: state.residentPresence.worldId }], same => { if (same) this.open(id); });
        }
        if (!project) return;
        const projectId = project.id;
        if (action === 'reassign') return this.send([{ type: 'AssignPalisadeCarpenter', projectId, workerId: this.worker }], () => {});
        if (action === 'cancel') return this.send([{ type: 'CancelPalisade', projectId }], () => {});
        const gate = palisadeSegments(project.line).find(s => s.kind === 'gate');
        if (action === 'gate' && gate) this.send([{ type: 'SetPalisadeGate', projectId,
            segmentId: palisadeSegmentId(project.id, gate.index), open: !project.gateOpen }], () => { this.message = ''; });
    }
    refresh() {
        if (this.root.hidden) return;
        if (this.epoch !== this.session.personalHistoryEpoch) return this.close();
        const state = this.session.readSnapshot(), projects = state.fortifications?.projects ?? [];
        const project = projects.find(p => p.id === this.subject), worker = state.personas[this.worker];
        const carpenter = worker?.occupation === 'boatbuilder';
        const candidates = Object.values(state.personas).filter(p => p.deathWinter === null &&
            personaAge(state, p.id) >= state.mechanics!.config.workAge);
        const select = '<label>Resident <select name="carpenter">' + candidates.map(p =>
            '<option value="' + esc(p.id) + '"' + (p.id === this.worker ? ' selected' : '') + '>' +
            esc(p.name) + ' · ' + esc(occupationLabel(p.occupation)) + '</option>').join('') + '</select></label>';
        const appoint = select + (!carpenter && worker ? button('assign', 'Appoint Carpenter') : '');
        let body: string;
        if (this.choosing || project) this.root.removeAttribute('data-placement-review');
        if (this.choosing) {
            body = button('back', 'Back to plan');
        } else if (project) {
            const name = state.personas[project.workerId]?.name ?? state.personaArchive?.[project.workerId]?.name ?? project.workerId;
            const gate = project.line.modules.includes('gate');
            body = '<p><strong>' + esc(this.segment ?? project.id) + '</strong> · ' + project.status + '</p><p>Carpenter · ' + esc(name) + '</p>';
            if (project.status === 'building') {
                const percent = Math.floor(project.progress * 100 / project.work);
                const assigned = state.personas[project.workerId], unavailable = assigned?.occupation === 'boatbuilder'
                    ? inspectWork(state, project.workerId, true).reason : 'awaiting Carpenter';
                body += '<progress max="100" value="' + percent + '"></progress> ' + percent + '%<p>' + project.cost +
                    ' Materials reserved' + (unavailable ? ' · ' + esc(unavailable.replaceAll('-', ' ')) : '') + '</p>' + appoint +
                    button('reassign', 'Assign to this project', !carpenter || this.worker === project.workerId) + button('cancel', 'Cancel construction');
            } else {
                body += '<p>' + project.consumed + ' Materials used · ' + project.refunded + ' refunded</p>';
                if (gate && project.status === 'complete') body += '<p>Gate ' + (project.gateOpen ? 'open' : 'closed') + '</p>' +
                    button('gate', project.gateOpen ? 'Close gate' : 'Open gate');
            }
            body += button('new', 'Plan another line');
        } else {
            const quote = palisadeQuote(this.line(), state.fortifications?.policy);
            const availability = carpenter ? inspectWork(state, this.worker, true).reason : null;
            const occupied = projects.some(p => p.status === 'building' && p.workerId === this.worker);
            const budget = state.stocks.materials >= quote.cost;
            const review = !!this.start && isMobileLayout();
            this.root.toggleAttribute('data-placement-review', review);
            const setup = review ? '<p>' + esc(worker?.name ?? '') + ' · ' + layouts[this.layout].label + '</p>' :
                appoint + '<label>Wall line <select name="layout">' + layouts.map((l, i) =>
                    '<option value="' + i + '"' + (i === this.layout ? ' selected' : '') + '>' + l.label + '</option>').join('') + '</select></label>';
            const placement = review ? button('edit', 'Edit plan') :
                button('suggest', 'Find clear ground', !carpenter || !budget || !!availability || occupied) + button('place', 'Choose on map');
            body = setup + (availability || occupied ? '<p>Carpenter unavailable · ' +
                (availability ? esc(availability.replaceAll('-', ' ')) : 'already building') + '</p>' : '') +
                '<p>' + quote.cost + ' Materials (' + state.stocks.materials + ' available) · ' +
                (quote.work / 10000) + ' ticks at full productivity</p>' + placement +
                button('rotate', 'Rotate 45° · ' + this.heading * 45 + '°') +
                (this.start ? '<p>' + (this.reason ? esc(this.reason) : 'Clear footprint · ready to build') + '</p>' : '') +
                button('build', 'Confirm construction', !carpenter || !budget || !!availability || occupied || !this.start || !!this.reason);
            if (!review && projects.length) body += '<h3>Settlement projects</h3>' + projects.map(p => '<button data-project="' + esc(p.id) + '">' +
                esc(p.id) + ' · ' + p.status + '</button>').join('');
        }
        updateView(this.root, '<header><h2>Fortifications</h2>' + button('close', 'Close') + '</header><fieldset' +
            (this.pending ? ' disabled' : '') + '>' + body + '</fieldset><p role="status">' + esc(this.message) + '</p>');
    }
    dispose() { this.abort.abort(); this.close(); this.root.remove(); }
}
