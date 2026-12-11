import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { load } from './load-source.mjs';

const { Color, Scene, Group, Mesh, InstancedMesh, BoxGeometry, MeshStandardMaterial, Texture, Vector3, ShaderLib } =
    createRequire(import.meta.url)('three');
const { fjordAtmosphereStudy, fjordMaterialStudy, studySolarProgress } = load('../src/config/FjordAtmosphereStudy.ts');
const { WorldLighting } = load('../src/core/WorldLighting.ts');
const { fjordPresentation } = load('../src/config/FjordPresentation.ts');
const { SeasonTint } = load('../src/world/SeasonTint.ts');
const { StructureSeasonTint } = load('../src/world/StructureSeasonTint.ts');
const { FjordsideWater } = load('../src/world/FjordsideWater.ts');
const { DirectionalAtmosphere } = load('../src/world/DirectionalAtmosphere.ts');
const { northernLightProfile } = load('../src/config/NorthernSeasonalLight.ts');
const { tintNativeTerrainPlane } = load('../src/world/FjordMaterialPlanes.ts');

const study = (look, layers) =>
    fjordAtmosphereStudy(new URLSearchParams({ atmosphereStudy: look, atmosphereLayers: layers }));

function lightFixture(look, layers) {
    const settings = study(look, layers);
    const scene = new Scene(), renderer = { shadowMap: {}, toneMappingExposure: 1 };
    const lighting = new WorldLighting(scene, renderer, { windowMaterials: [], fireMaterials: [] },
        new Vector3(), new Vector3(), 'low', fjordPresentation.lighting, settings);
    lighting.setSeason(.5, undefined, studySolarProgress(settings, .48));
    const inspect = () => ({
        ambient: lighting.ambient.intensity, solar: lighting.directional.intensity,
        ratio: renderer.toneMappingExposure, sky: lighting.skyColor.getHex(),
        fog: [lighting.fog.near, lighting.fog.far, lighting.fog.color.getHex()],
    });
    return { lighting, renderer, scene, inspect };
}

test('ordinary play uses the approved materials and follows the calendar', () => {
    for (const search of ['', 'debugPerf=1', 'atmosphereMaterials=off']) {
        const query = new URLSearchParams(search);
        const settings = fjordAtmosphereStudy(query);
        assert.equal(settings.look, 'auto');
        assert.deepEqual([...settings.layers], ['light', 'palette', 'fog', 'dressing', 'water']);
        assert.equal(studySolarProgress(settings, .36), .36);
    }
    assert.deepEqual(fjordMaterialStudy(new URLSearchParams()),
        fjordMaterialStudy(new URLSearchParams('atmosphereMaterials=planes')));
    for (const search of ['atmosphereStudy=off', 'lighting=baseline', 'sunlight=northern-v1']) {
        const query = new URLSearchParams(search);
        assert.equal(fjordAtmosphereStudy(query), undefined);
        assert.equal(fjordMaterialStudy(query), undefined);
    }
    assert.equal(fjordMaterialStudy(new URLSearchParams('atmosphereStudy=day')), undefined);
    assert.equal(fjordMaterialStudy(new URLSearchParams('atmosphereMaterials=off')), undefined);
});

test('fixed comparison samples use the existing sun bearing before the selected lighting layer', () => {
    assert.equal(fjordAtmosphereStudy(new URLSearchParams('atmosphereLayers=light')), undefined);
    assert.equal(fjordAtmosphereStudy(new URLSearchParams('atmosphereStudy=typo')), undefined);
    assert.deepEqual([...study('golden', 'water,typo,palette,water').layers], ['palette', 'water']);
    assert.equal(studySolarProgress(study('auto', 'light'), .36), .36);
    for (const [look, elevation] of [['golden', 10], ['blue', -3], ['day', 45]]) {
        const sun = northernLightProfile(studySolarProgress(study(look, 'none'), .5));
        assert.ok(Math.abs(sun.sunElevation * 180 / Math.PI - elevation) < 1e-10);
        assert.equal(Math.atan2(sun.sunDirection[0], sun.sunDirection[2]), Math.PI * .75);
    }
});

test('neutral daylight retains native sun, fog, exposure and atmosphere consumers', () => {
    const baseline = lightFixture('day', 'none'), candidate = lightFixture('day', 'light,fog,water');
    const automatic = lightFixture('auto', 'light,fog,water');
    try {
        automatic.lighting.setSeason(.5, undefined, .5);
        assert.deepEqual(candidate.inspect(), baseline.inspect());
        assert.deepEqual(automatic.inspect(), baseline.inspect());
        const direction = new Vector3(), color = new Color();
        const expected = new Vector3(), expectedColor = new Color();
        assert.equal(candidate.lighting.copySeasonalSun(direction, color),
            baseline.lighting.copySeasonalSun(expected, expectedColor));
        assert.deepEqual(direction, expected);
        assert.deepEqual(color, expectedColor);
        assert.equal(automatic.lighting.copySeasonalSun(direction, color),
            baseline.lighting.copySeasonalSun(expected, expectedColor));
        assert.deepEqual(direction, expected);
        assert.deepEqual(color, expectedColor);
    } finally { baseline.lighting.dispose(); candidate.lighting.dispose(); automatic.lighting.dispose(); }
});

test('calendar-driven lighting reaches both reviewed evening looks', () => {
    const automatic = lightFixture('auto', 'light,palette,fog,dressing,water');
    try {
        for (const look of ['golden', 'blue']) {
            const fixed = lightFixture(look, 'light,palette,fog,dressing,water');
            try {
                const progress = studySolarProgress(study(look, 'none'), .5);
                automatic.lighting.setSeason(.5, undefined, progress);
                assert.deepEqual(automatic.inspect(), fixed.inspect());
                assert.equal(automatic.lighting.darkness, fixed.lighting.darkness);
            } finally { fixed.lighting.dispose(); }
        }
    } finally { automatic.lighting.dispose(); }
});

test('material study has independent native and family selections', () => {
    const parse = mode => fjordMaterialStudy(new URLSearchParams({ atmosphereMaterials: mode }));
    assert.equal(parse('off'), undefined);
    assert.deepEqual(parse('native'), { nativeTerrain: true, families: new Set() });
    assert.deepEqual([...parse('stone').families], ['stone']);
    assert.deepEqual([...parse('planes').families], ['terrain', 'canopy', 'stone', 'timber']);
    const low = new Color(0xffffff), high = low.clone();
    tintNativeTerrainPlane(low, 0, 0, 0, .35);
    tintNativeTerrainPlane(high, 32, 29, 0, .92);
    assert.ok(high.r > low.r && high.g > low.g && high.b < low.b);
});

test('material planes share instance owners and retain native maps, snow, wind hooks and stable keys', () => {
    const map = new Texture(), geometry = new BoxGeometry();
    const ground = new MeshStandardMaterial({ name: 'Ground037', map, roughnessMap: map });
    const leaves = new MeshStandardMaterial({ name: 'leaves', map, normalMap: map });
    const stones = new MeshStandardMaterial({ name: 'rock', map });
    const timber = new MeshStandardMaterial({ name: 'roof', map });
    leaves.onBeforeCompile = shader => { shader.vertexShader += '\n// original wind'; };
    leaves.customProgramCacheKey = () => 'wind';
    const root = new Group(), terrain = new Mesh(geometry, ground), house = new Mesh(geometry, timber);
    const tree = new InstancedMesh(geometry, leaves, 2);
    const rock = new InstancedMesh(geometry, stones, 2), boulder = new InstancedMesh(geometry, stones, 1);
    tree.name = 'kaykit-conifer-a'; tree.userData.seasonalFoliage = true;
    rock.name = 'kaykit-rock-small-a'; boulder.name = 'kaykit-boulder-b';
    root.add(terrain, house, tree, rock, boulder);
    const selection = fjordMaterialStudy(new URLSearchParams('atmosphereMaterials=planes'));
    const season = new SeasonTint(root, terrain, 30, true, selection);
    const building = new StructureSeasonTint(house, 'upward', true);
    const compile = material => {
        const shader = { ...ShaderLib.standard, uniforms: {} };
        material.onBeforeCompile(shader, {});
        assert.equal(shader.vertexShader.match(/varying vec3 vStudyPlaneNormal;/g)?.length, 1);
        assert.ok(shader.fragmentShader.indexOf('fjordMaterialPlane(diffuseColor.rgb)') <
            shader.fragmentShader.indexOf('#include <color_fragment>'));
        return shader;
    };
    try {
        assert.equal(rock.material, boulder.material);
        assert.notEqual(rock.material, stones);
        assert.equal(tree.material.normalMap, map);
        assert.equal(terrain.material.roughnessMap, map);
        assert.equal(house.material.map, map);
        assert.match(compile(tree.material).vertexShader, /original wind/);
        assert.match(compile(tree.material).fragmentShader, /seasonSnowAmount/);
        assert.match(compile(ground).fragmentShader, /summitCap/);
        assert.match(compile(house.material).fragmentShader, /structureSnowAmount/);
        const key = rock.material.customProgramCacheKey();
        season.refreshFoliage(root);
        assert.equal(rock.material.customProgramCacheKey(), key);
    } finally {
        building.dispose(); season.dispose();
        assert.equal(tree.material, leaves);
        assert.equal(rock.material, stones);
        assert.equal(house.material, timber);
        for (const resource of [ground, leaves, stones, timber, geometry, map]) resource.dispose();
    }
});

test('fog, native lighting and water colors are independent and stable across a paused render loop', () => {
    const fixtures = ['none', 'fog', 'light', 'water'].map(layer => lightFixture('golden', layer));
    const [baseline, haze, sun, waterOnly] = fixtures;
    const water = new FjordsideWater(0, { x: 0, z: 0 }, 'low', undefined, true);
    const atmosphere = new DirectionalAtmosphere();
    try {
        const { fog: startingFog, ...startingLight } = baseline.inspect();
        const { fog: newFog, ...newLight } = haze.inspect();
        assert.deepEqual(newLight, startingLight);
        assert.ok(newFog[0] < startingFog[0] && newFog[1] < startingFog[1]);
        assert.ok(sun.inspect().solar > startingLight.solar);
        assert.deepEqual(sun.inspect().fog, startingFog);
        assert.deepEqual(waterOnly.inspect(), baseline.inspect());
        const paused = fixtures.map(fixture => fixture.inspect());
        for (let frame = 0; frame < 60; frame++) {
            for (const fixture of fixtures) fixture.lighting.update(1, .5, .016, false);
        }
        assert.deepEqual(fixtures.map(fixture => fixture.inspect()), paused);
        atmosphere.update(sun.lighting);
        assert.equal(atmosphere.uniforms.uFjordSolarStrength.value, sun.lighting.directional.intensity);
        const direction = atmosphere.uniforms.uFjordSunDirection.value;
        assert.ok(Math.abs(Math.atan2(direction.x, direction.z) * 180 / Math.PI - 38) < 1e-10);
        assert.ok(Math.abs(Math.asin(direction.y) * 180 / Math.PI - 10) < 1e-10);
        const uniforms = water.mesh.material.uniforms;
        const deep = uniforms.uDeepColor.value.getHex(), shallow = uniforms.uShallowColor.value.getHex();
        const programVersion = water.mesh.material.version;
        water.update(1, waterOnly.lighting);
        assert.notEqual(uniforms.uDeepColor.value.getHex(), deep);
        assert.notEqual(uniforms.uShallowColor.value.getHex(), shallow);
        assert.equal(water.mesh.material.version, programVersion);
        assert.ok(fixtures.every(item => item.scene.children.filter(node => node.isLight && node.castShadow).length === 1));
    } finally {
        water.dispose();
        atmosphere.dispose();
        for (const fixture of fixtures) fixture.lighting.dispose();
    }
});

test('palette edits preserve snow strength, source maps and the original structure materials', () => {
    const map = new Texture();
    const rock = new MeshStandardMaterial({ name: 'mossy_rock', map, color: 0xffffff });
    const roof = new MeshStandardMaterial({ name: 'roof', map, color: 0xffffff });
    const geometry = new BoxGeometry();
    const root = new Group(), terrain = new Mesh(geometry, rock), house = new Mesh(geometry, roof);
    root.add(terrain, house);
    const season = new SeasonTint(root, terrain, null, true);
    const building = new StructureSeasonTint(house);
    try {
        season.applyAppearance({ ground: new Color(0xffffff), foliage: new Color(0xffffff), snowAmount: .4 });
        assert.notEqual(rock.color.getHex(), 0xffffff);
        assert.deepEqual(season.inspect().snowAmounts, [.4]);
        building.setSnowAmount(.4);
        building.applyAtmospherePalette();
        assert.equal(building.inspect().amount, .4);
        assert.notEqual(house.material.color.getHex(), roof.color.getHex());
        assert.equal(house.material.map, map);
        assert.equal(roof.color.getHex(), 0xffffff);
    } finally {
        building.dispose();
        season.dispose();
        assert.equal(house.material, roof);
        assert.equal(rock.color.getHex(), 0xffffff);
        assert.equal(rock.map, map);
        roof.dispose(); rock.dispose(); map.dispose(); geometry.dispose();
    }
});
