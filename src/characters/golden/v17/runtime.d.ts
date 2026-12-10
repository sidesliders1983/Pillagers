import type { GoldenHead, GoldenHeadId, GoldenFigure, GoldenProfile } from '../GoldenFigure';

export function bodyReference(id: GoldenHeadId): { fit: Record<string, number> };
export function resolveHeadStudyParameters(options: Partial<GoldenHead> & { id: GoldenHeadId }): GoldenHead;
export function profileForStudyHead(options: Partial<GoldenHead> & { id: GoldenHeadId; bodySeed?: number }): GoldenProfile;
export function createCharacter(profile: GoldenProfile): GoldenFigure;
export const DEFAULT_MESHY_IDLE: 'Idle_11';
export const MESHY_CLIPS: ReadonlyArray<{ name: string; duration: number; once: boolean; source: number }>;
