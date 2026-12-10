// C6-Tm.js - Melting temperature of an aligned oligo/template duplex
// Verbatim port of CFS TmCalculator.run (ConstructionFileSimulator commit 0e5cbb5,
// src/org/ucb/c5/constructionfile/simulators/TmCalculator.java:23,29-42,50-79).
// Stage 2 of the PCR port; the CFS constant and formula are kept as-is, including
// the commented-out salt-corrected form.
//
// Known divergence, inherited from CFS: 11 of the 26 UPenn cases in
// TmCalculatorTest.java fall outside their asserted ranges on CFS's own Java
// (UPenTest 67.68 vs 72-74; NNNNNN -23.3 vs 57-59). test/tm.test.js marks them.

const Adjustment = 60.0;

// seqA, seqB: two aligned strings of equal length (the duplex, gaps included).
function tm(seqA, seqB) {
    const S1 = String(seqA);
    const S2 = String(seqB);

    const percentGC = computesPercentGC(S1);
    const percentMismatching = computesPercentMismatching(S1, S2);
    const duplexLength = S1.length;
    const NaConcentration = 0.1;

    //const Tm = 81.5 + 16.6 * Math.log10(NaConcentration / (1.0 + 0.7 * NaConcentration)) + 0.41 * percentGC - 500.0 / duplexLength - percentMismatching;

    const Tm = Adjustment + 0.41 * percentGC - 500.0 / duplexLength - percentMismatching;

    return Tm;
}

// Percentage of G or C in S1 (S2 is not consulted, as in CFS).
function computesPercentGC(S1) {
    let numberGC = 0.0;
    for (let i = 0; i < S1.length; i++) {
        const Base = S1[i];
        if (Base === 'G' || Base === 'C') {
            numberGC++;
        }
    }
    return numberGC / S1.length * 100.0;
}

// Percentage of positions where S1 and S2 differ.
function computesPercentMismatching(S1, S2) {
    let numberMismatching = 0.0;
    for (let i = 0; i < S1.length; i++) {
        if (S1[i] !== S2[i]) {
            numberMismatching++;
        }
    }
    return numberMismatching / S1.length * 100.0;
}

export { tm };
