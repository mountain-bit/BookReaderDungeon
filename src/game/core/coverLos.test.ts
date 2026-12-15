import { describe, expect, it } from 'vitest';
import {
  classifyMissFromCoverReport,
  createGridCoverView,
  evaluateVisibilityAndCover,
} from './coverLos';
import { createGridMap, posKey, setTile, type CoverLevel } from './grid';

describe('System osłon i 4-liniowa widoczność (coverLos.ts)', () => {
  it('1. Osie N/E/S/W: 4/4 czyste linie i brak zahaczenia o ściany w sąsiednim rzędzie', () => {
    const map = createGridMap(8, 5, 'floor');
    // Ściany bezpośrednio nad i pod korytarzem strzału (nie mogą blokować strzału w osi E)
    for (let x = 1; x <= 6; x += 1) {
      setTile(map, x, 1, 'wall');
      setTile(map, x, 3, 'wall');
    }

    const view = createGridCoverView(map);
    const reportE = evaluateVisibilityAndCover(view, { x: 1, y: 2 }, { x: 6, y: 2 });
    const reportW = evaluateVisibilityAndCover(view, { x: 6, y: 2 }, { x: 1, y: 2 });

    expect(reportE.isVisible).toBe(true);
    expect(reportE.clearRayCount).toBe(4);
    expect(reportE.blockedRayCount).toBe(0);
    expect(reportE.effectiveCover).toBe('none');
    expect(reportW.clearRayCount).toBe(4);

    // Oś pionowa N/S
    const mapNS = createGridMap(5, 8, 'floor');
    setTile(mapNS, 1, 3, 'wall');
    setTile(mapNS, 3, 3, 'wall');
    const reportS = evaluateVisibilityAndCover(createGridCoverView(mapNS), { x: 2, y: 1 }, { x: 2, y: 6 });
    const reportN = evaluateVisibilityAndCover(createGridCoverView(mapNS), { x: 2, y: 6 }, { x: 2, y: 1 });
    expect(reportS.clearRayCount).toBe(4);
    expect(reportN.clearRayCount).toBe(4);
  });

  it('2. Skosy (|dx| > |dy| oraz |dy| > |dx|): deterministyczne wyliczenie 4 linii i długości', () => {
    const map = createGridMap(8, 8, 'floor');
    const view = createGridCoverView(map);

    const r1 = evaluateVisibilityAndCover(view, { x: 1, y: 2 }, { x: 5, y: 4 });
    const r2 = evaluateVisibilityAndCover(view, { x: 2, y: 1 }, { x: 4, y: 5 });

    expect(r1.isVisible).toBe(true);
    expect(r1.clearRayCount).toBe(4);
    expect(r1.rays).toHaveLength(4);
    expect(r1.avgVisibleRayLength).toBeGreaterThan(4);
    expect(r2.clearRayCount).toBe(4);
    expect(r2.avgVisibleRayLength).toBeCloseTo(r1.avgVisibleRayLength, 6);
  });

  it('3. Czysta przekątna 45°: 100% symetria lewo-prawo i obrotowa we wszystkich 4 ćwiartkach', () => {
    // Ćwiartka SE: (1,1) -> (4,4), ściana po stronie NE (2,1) vs lustrzana po stronie SW (1,2)
    const mapLeftWall = createGridMap(7, 7, 'floor');
    setTile(mapLeftWall, 2, 1, 'wall');
    const repLeft = evaluateVisibilityAndCover(
      createGridCoverView(mapLeftWall),
      { x: 1, y: 1 },
      { x: 4, y: 4 },
    );

    const mapRightWall = createGridMap(7, 7, 'floor');
    setTile(mapRightWall, 1, 2, 'wall');
    const repRight = evaluateVisibilityAndCover(
      createGridCoverView(mapRightWall),
      { x: 1, y: 1 },
      { x: 4, y: 4 },
    );

    expect(repLeft.clearRayCount).toBe(2);
    expect(repLeft.blockedRayCount).toBe(2);
    expect(repRight.clearRayCount).toBe(2);
    expect(repRight.blockedRayCount).toBe(2);
    expect(repLeft.computedHitChance).toBeCloseTo(repRight.computedHitChance, 8);

    // Symetria przez pozostałe 3 ćwiartki (SW, NW, NE) z pojedynczą ścianą boczną
    const mapSW = createGridMap(7, 7, 'floor');
    setTile(mapSW, 4, 1, 'wall');
    const repSW = evaluateVisibilityAndCover(createGridCoverView(mapSW), { x: 5, y: 1 }, { x: 2, y: 4 });

    const mapNW = createGridMap(7, 7, 'floor');
    setTile(mapNW, 4, 5, 'wall');
    const repNW = evaluateVisibilityAndCover(createGridCoverView(mapNW), { x: 5, y: 5 }, { x: 2, y: 2 });

    const mapNE = createGridMap(7, 7, 'floor');
    setTile(mapNE, 1, 4, 'wall');
    const repNE = evaluateVisibilityAndCover(createGridCoverView(mapNE), { x: 1, y: 5 }, { x: 4, y: 2 });

    expect(repSW.clearRayCount).toBe(2);
    expect(repNW.clearRayCount).toBe(2);
    expect(repNE.clearRayCount).toBe(2);
  });

  it('4. Wychylanie zza filaru: przejście od 0/4 (niewidoczny) przez 1/4..3/4 aż do 4/4 (otwarte)', () => {
    const map = createGridMap(9, 7, 'floor');
    setTile(map, 3, 3, 'wall'); // filar na środku
    const view = createGridCoverView(map);
    const params = { optimalRange: 10, rangeFalloffPerTile: 0 };

    // Prosto za filarem -> 0/4 linii, niewidoczny
    const blocked = evaluateVisibilityAndCover(view, { x: 1, y: 3 }, { x: 5, y: 3 }, params);
    expect(blocked.isVisible).toBe(false);
    expect(blocked.canShoot).toBe(false);
    expect(blocked.blockedRayCount).toBe(4);
    expect(blocked.effectiveCover).toBe('full');
    expect(blocked.computedHitChance).toBe(0);

    // Przesunięcie o 1 pole w górę: częściowe wychylenie zza filaru
    const partial = evaluateVisibilityAndCover(view, { x: 1, y: 2 }, { x: 5, y: 3 }, params);
    expect(partial.isVisible).toBe(true);
    expect(partial.clearRayCount).toBeGreaterThanOrEqual(1);
    expect(partial.clearRayCount).toBeLessThan(4);
    expect(partial.effectiveCover).toBe('half');
    expect(partial.computedHitChance).toBeGreaterThan(0);
    expect(partial.computedHitChance).toBeLessThan(1);

    // Wyjście poza oś filaru -> 4/4 czyste
    const open = evaluateVisibilityAndCover(view, { x: 1, y: 1 }, { x: 5, y: 3 }, params);
    expect(open.clearRayCount).toBe(4);
    expect(open.effectiveCover).toBe('none');
    expect(open.computedHitChance).toBe(1);
    expect(open.computedHitChance).toBeGreaterThan(partial.computedHitChance);
  });

  it('5. Diagonal Pinch: dwie ściany stykające się narożnikami całkowicie blokują strzał (4/4)', () => {
    const map = createGridMap(6, 6, 'floor');
    setTile(map, 2, 1, 'wall');
    setTile(map, 1, 2, 'wall');

    const report = evaluateVisibilityAndCover(
      createGridCoverView(map),
      { x: 1, y: 1 },
      { x: 2, y: 2 },
    );

    expect(report.isVisible).toBe(false);
    expect(report.blockedRayCount).toBe(4);
    expect(report.effectiveCover).toBe('full');
    expect(report.computedHitChance).toBe(0);
  });

  it('6. Półosłona: murek, zarośla, wielokrotna półosłona, inne jednostki oraz ignorowanie półosłon', () => {
    const map = createGridMap(8, 5, 'floor');
    setTile(map, 3, 2, 'low_cover'); // pierwsza półosłona
    const units = new Set([posKey({ x: 4, y: 2 })]); // druga (od jednostki)

    const reportOne = evaluateVisibilityAndCover(
      createGridCoverView(map),
      { x: 1, y: 2 },
      { x: 6, y: 2 },
      { optimalRange: 10, rangeFalloffPerTile: 0 },
    );
    expect(reportOne.isVisible).toBe(true);
    expect(reportOne.halfCoverRayCount).toBe(4);
    expect(reportOne.effectiveCover).toBe('half');
    expect(reportOne.computedHitChance).toBeCloseTo(0.65, 5);

    const reportTwo = evaluateVisibilityAndCover(
      createGridCoverView(map, { unitPositions: units }),
      { x: 1, y: 2 },
      { x: 6, y: 2 },
      { optimalRange: 10, rangeFalloffPerTile: 0 },
    );
    expect(reportTwo.computedHitChance).toBeCloseTo(0.52, 5);
    expect(reportTwo.computedHitChance).toBeLessThan(reportOne.computedHitChance);

    // Ignorowanie osłony jednostek przywraca 0.65
    const ignoreUnits = evaluateVisibilityAndCover(
      createGridCoverView(map, { unitPositions: units }),
      { x: 1, y: 2 },
      { x: 6, y: 2 },
      { optimalRange: 10, rangeFalloffPerTile: 0, ignoresUnitCover: true },
    );
    expect(ignoreUnits.computedHitChance).toBeCloseTo(0.65, 5);

    // Ignorowanie półosłony + modyfikator kary
    const ignoreHalf = evaluateVisibilityAndCover(
      createGridCoverView(map, { unitPositions: units }),
      { x: 1, y: 2 },
      { x: 6, y: 2 },
      { optimalRange: 10, rangeFalloffPerTile: 0, ignoresHalfCover: true },
    );
    expect(ignoreHalf.computedHitChance).toBe(1);

    const sniperMod = evaluateVisibilityAndCover(
      createGridCoverView(map),
      { x: 1, y: 2 },
      { x: 6, y: 2 },
      { optimalRange: 10, rangeFalloffPerTile: 0, coverPenaltyMultiplier: 0.5 },
    );
    // 1 - (1 - 0.65) * 0.5 = 0.825
    expect(sniperMod.computedHitChance).toBeCloseTo(0.825, 5);
  });

  it('7. Wychylanie nad własną sąsiednią półosłoną (ignoreAttackerAdjacentHalfCover: true)', () => {
    const map = createGridMap(7, 3, 'floor');
    setTile(map, 2, 1, 'low_cover'); // murek tuż przed bohaterem (1,1)

    const view = createGridCoverView(map);
    const params = { optimalRange: 10, rangeFalloffPerTile: 0 };

    // Strzał bohatera zza własnego murka -> bez kary półosłony (4/4 czyste)
    const outgoing = evaluateVisibilityAndCover(view, { x: 1, y: 1 }, { x: 5, y: 1 }, params);
    expect(outgoing.clearRayCount).toBe(4);
    expect(outgoing.computedHitChance).toBe(1);

    // Strzał wroga z (5,1) w bohatera za murkiem -> pełna kara półosłony (0.65)
    const incoming = evaluateVisibilityAndCover(view, { x: 5, y: 1 }, { x: 1, y: 1 }, params);
    expect(incoming.halfCoverRayCount).toBe(4);
    expect(incoming.computedHitChance).toBeCloseTo(0.65, 5);

    // Nigdy nie ignoruje pełnej osłony!
    setTile(map, 2, 1, 'wall');
    const wallBlock = evaluateVisibilityAndCover(view, { x: 1, y: 1 }, { x: 5, y: 1 }, params);
    expect(wallBlock.isVisible).toBe(false);
    expect(wallBlock.computedHitChance).toBe(0);

    // Gdy cel stoi bezpośrednio po drugiej stronie murka (dist=1), osłona celu nie jest ignorowana
    setTile(map, 2, 1, 'low_cover');
    const adjacentTarget = evaluateVisibilityAndCover(view, { x: 1, y: 1 }, { x: 3, y: 1 }, params);
    expect(adjacentTarget.halfCoverRayCount).toBe(4);
  });

  it('8. Dynamiczne zniszczenie pełnej osłony (np. ścięcie drzewa) odsłania wszystkie 4 linie', () => {
    const map = createGridMap(7, 3, 'floor');
    const interactableCovers = new Map<string, CoverLevel>([['3,1', 'full']]);

    const beforeChop = evaluateVisibilityAndCover(
      createGridCoverView(map, { interactableCovers }),
      { x: 1, y: 1 },
      { x: 5, y: 1 },
    );
    expect(beforeChop.isVisible).toBe(false);
    expect(beforeChop.blockedRayCount).toBe(4);

    // Po ścięciu drzewa usuwamy przeszkodę
    interactableCovers.delete('3,1');
    const afterChop = evaluateVisibilityAndCover(
      createGridCoverView(map, { interactableCovers }),
      { x: 1, y: 1 },
      { x: 5, y: 1 },
    );
    expect(afterChop.isVisible).toBe(true);
    expect(afterChop.clearRayCount).toBe(4);
  });

  it('9. Długość linii i optimalRange obniżają szansę trafienia powyżej zasięgu optymalnego', () => {
    const map = createGridMap(12, 3, 'floor');
    const view = createGridCoverView(map);

    const close = evaluateVisibilityAndCover(view, { x: 1, y: 1 }, { x: 4, y: 1 }, {
      maxRange: 8,
      optimalRange: 3.5,
      rangeFalloffPerTile: 0.06,
    });
    const far = evaluateVisibilityAndCover(view, { x: 1, y: 1 }, { x: 9, y: 1 }, {
      maxRange: 8,
      optimalRange: 3.5,
      rangeFalloffPerTile: 0.06,
    });

    expect(close.breakdown.distanceFactorAvg).toBe(1);
    expect(far.breakdown.distanceFactorAvg).toBeLessThan(1);
    expect(far.computedHitChance).toBeLessThan(close.computedHitChance);
  });

  it('10. Guard dx === 0 && dy === 0 dla tego samego pola (self-cast)', () => {
    const map = createGridMap(5, 5, 'floor');
    const report = evaluateVisibilityAndCover(
      createGridCoverView(map),
      { x: 2, y: 2 },
      { x: 2, y: 2 },
      { minRange: 0 },
    );

    expect(report.isVisible).toBe(true);
    expect(report.canShoot).toBe(true);
    expect(report.clearRayCount).toBe(4);
    expect(report.avgVisibleRayLength).toBe(0);
    expect(report.computedHitChance).toBe(1);
  });

  it('11. classifyMissFromCoverReport: rozróżnia cover (full i half), evaded, inaccurate oraz deterministyczny missSide', () => {
    // 1) Pełna osłona (blocked_full) -> missReason: 'cover' z blockingTile i blockingPoint
    const fullMap = createGridMap(7, 3, 'floor');
    setTile(fullMap, 3, 1, 'wall');
    const fullReport = evaluateVisibilityAndCover(
      createGridCoverView(fullMap),
      { x: 1, y: 1 },
      { x: 5, y: 1 },
      { optimalRange: 10, rangeFalloffPerTile: 0 },
    );
    const fullMiss = classifyMissFromCoverReport(fullReport, 0.2);
    expect(fullMiss.missReason).toBe('cover');
    expect(fullMiss.coverObstacleTile).toEqual({ x: 3, y: 1 });
    expect(fullMiss.coverObstaclePoint).toBeDefined();
    expect(fullMiss.missSide).toBe(1); // floor(0.2 * 1000) = 200 -> parzyste -> 1

    // 2) Półosłona (half_cover, low_cover) przy wysokiej bazowej celności -> missReason: 'cover'
    const halfMap = createGridMap(7, 3, 'floor');
    setTile(halfMap, 3, 1, 'low_cover');
    const halfReport = evaluateVisibilityAndCover(
      createGridCoverView(halfMap),
      { x: 1, y: 1 },
      { x: 5, y: 1 },
      { baseAccuracy: 1.0, defenderEvasion: 0, optimalRange: 10, rangeFalloffPerTile: 0 },
    );
    const halfMiss = classifyMissFromCoverReport(halfReport, 0.801);
    expect(halfMiss.missReason).toBe('cover');
    expect(halfMiss.coverObstacleTile).toEqual({ x: 3, y: 1 });
    expect(halfMiss.coverObstaclePoint).toEqual({ x: 3.5, y: 1.5 });
    expect(halfMiss.missSide).toBe(-1); // floor(0.801 * 1000) = 801 -> nieparzyste -> -1

    // 3) Czysta linia + wysoki unik celu -> missReason: 'evaded' bez obstacle
    const clearMap = createGridMap(7, 3, 'floor');
    const evadeReport = evaluateVisibilityAndCover(
      createGridCoverView(clearMap),
      { x: 1, y: 1 },
      { x: 5, y: 1 },
      { baseAccuracy: 1.0, defenderEvasion: 0.4, optimalRange: 10, rangeFalloffPerTile: 0 },
    );
    const evadeMiss = classifyMissFromCoverReport(evadeReport, 0.85);
    expect(evadeMiss.missReason).toBe('evaded');
    expect(evadeMiss.coverObstacleTile).toBeUndefined();
    expect(evadeMiss.coverObstaclePoint).toBeUndefined();
    expect(evadeMiss.missSide).toBe(1);

    // 4) Czysta linia + niska celność i kara za dystans (bez uniku i osłon) -> missReason: 'inaccurate'
    const farReport = evaluateVisibilityAndCover(
      createGridCoverView(createGridMap(12, 3, 'floor')),
      { x: 1, y: 1 },
      { x: 10, y: 1 },
      { baseAccuracy: 0.75, defenderEvasion: 0, optimalRange: 2, rangeFalloffPerTile: 0.08 },
    );
    const inaccurateMiss = classifyMissFromCoverReport(farReport, 0.913);
    expect(inaccurateMiss.missReason).toBe('inaccurate');
    expect(inaccurateMiss.coverObstacleTile).toBeUndefined();
    expect(inaccurateMiss.missSide).toBe(-1);

    // 5) Mieszane wagi (cover + evasion + inaccuracy) rozdzielają przedział proporcjonalnie
    const mixedReport = evaluateVisibilityAndCover(
      createGridCoverView(halfMap),
      { x: 1, y: 1 },
      { x: 5, y: 1 },
      { baseAccuracy: 0.85, defenderEvasion: 0.2, optimalRange: 10, rangeFalloffPerTile: 0 },
    );
    // computedHitChance = 0.65 * 0.65 = 0.4225; coverWeight = 0.35, evasionWeight = 0.2, inaccuracyWeight = 0.15
    const rLow = mixedReport.computedHitChance + 0.05; // początek przedziału pudła -> cover
    const rMid = mixedReport.computedHitChance + (1 - mixedReport.computedHitChance) * 0.65; // środek -> evaded
    const rHigh = 0.99; // końcówka -> inaccurate
    expect(classifyMissFromCoverReport(mixedReport, rLow).missReason).toBe('cover');
    expect(classifyMissFromCoverReport(mixedReport, rMid).missReason).toBe('evaded');
    expect(classifyMissFromCoverReport(mixedReport, rHigh).missReason).toBe('inaccurate');
  });
});
