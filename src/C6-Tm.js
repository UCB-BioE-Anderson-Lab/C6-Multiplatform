// C6-Tm.js - Melting temperature of an aligned oligo/target duplex
//
// tm()    nearest-neighbour model (the default). Every constant below names its
//         paper, table and units; a number with no source does not go in.
// tmCFS() the legacy CFS empirical formula, kept only to explain CFS's own
//         thresholds. Not the default; uncited, and -23.3 C for NNNNNN.
//
// Model: SantaLucia (1998) PNAS 95:1460-1465 unified NN parameters,
//   Tm(1 M) = 1000 * dH / (dS + R ln(Ct/4)) - 273.15,
// then the Owczarzy et al. (2004) Biochemistry 43:3537-3554 Na+ correction.
// Ct/4 is the non-self-complementary form (SantaLucia 1998, text under Eq. 3:
// "CT ... is replaced by CT/4 if the strands are in equal concentration").
// The oligo pairs with a template, not with itself, so the symmetry term of
// SantaLucia 1998 Table 2 never applies here and is not carried.
//
// CONSERVATIVE RULE (Chris, msg 1a2612aa84e0258e, 2026-12-10): where a
// configuration has no published parameter, or two sources disagree, take the
// value that gives the LOWER Tm, so the simulator is reluctant to call a site
// annealed. Concretely:
//   - a mismatch at either end of the duplex gets no stacking credit: the
//     terminal non-pairing positions are trimmed and the duplex is scored from
//     the last Watson-Crick pair inward (terminal-mismatch parameters exist
//     only as SantaLucia & Peyret 2001 patent application WO 01/94611, not a
//     peer-reviewed table, and they are stabilizing, so omitting them lowers Tm);
//   - a mismatch one pair in from either end (penultimate) is outside every
//     IMM paper's data: Allawi & SantaLucia 1997 Biochemistry 36:10581,
//     "Effects of Terminal and Penultimate G.T Mismatches" ("caution is
//     required ... at the penultimate position, particularly when the
//     terminal base pair is A-T"), and the same exclusion in the G.A, C.T,
//     A.C and Peyret papers. So the segment is scored both ways, with the
//     IMM stack and with the end pair and mismatch frayed off, and the LOWER
//     Tm is kept (repeated while the new end is again penultimate);
//   - two adjacent mismatches, a gap, or a non-ACGT base have no parameter:
//     the duplex is split there and the best single segment is reported, with
//     no credit for bridging the loop;
//   - a segment the two-state model cannot represent (dH >= 0, a non-negative
//     denominator, or a 1 M Tm past the GG/CC polymer limit) is refused, not
//     clamped, and skipped like one with no parameter;
//   - nothing pairs at all, or nothing scoreable remains: -Infinity (never anneals).
//
// seqA: the oligo, 5'->3'. seqB: the target aligned position-for-position in
// the SAME sense as seqA (so a perfect match is seqA === seqB, as in CFS's
// TmCalculator). Position i pairs seqA[i] with the complement of seqB[i].

// R, gas constant, cal/(K mol): SantaLucia 1998, Eq. 3 legend (1.987 cal/K mol).
const R = 1.987;

// 0 C in kelvin (SI definition).
const KELVIN = 273.15;

// Default conditions. These are reaction conditions, not fitted constants:
// set by plan 20261210T101833-4c0b T2 from Chris msg 1a2612aa84e0258e
// (50 mM Na+, 0.25 uM oligo), the usual primer-design defaults.
const DEFAULT_NA_M = 0.050;   // [Na+], mol/L, as Owczarzy 2004 takes it
const DEFAULT_CT_M = 0.25e-6; // total strand concentration Ct, mol/L

// Watson-Crick nearest-neighbour stacks: [dH kcal/mol, dS cal/(K mol)], 1 M NaCl.
// SantaLucia 1998, Table 2 ("Unified oligonucleotide dH and dS NN parameters
// in 1 M NaCl"). Key "XY/ZW": top strand 5'-XY-3' over bottom 3'-ZW-5'.
// (The step that ordered this called it Table 1; in the paper Table 1 holds
// dG37 only, Table 2 holds dH/dS. Checked against PMC19045, 2026-12-10.)
const NN = {
    'AA/TT': [-7.9, -22.2],
    'AT/TA': [-7.2, -20.4],
    'TA/AT': [-7.2, -21.3],
    'CA/GT': [-8.5, -22.7],
    'GT/CA': [-8.4, -22.4],
    'CT/GA': [-7.8, -21.0],
    'GA/CT': [-8.2, -22.2],
    'CG/GC': [-10.6, -27.2],
    'GC/CG': [-9.8, -24.4],
    'GG/CC': [-8.0, -19.9],
};

// Initiation, applied once per duplex end according to that end's pair:
// [dH kcal/mol, dS cal/(K mol)]. SantaLucia 1998, Table 2, rows
// "Init. w/term. G.C" and "Init. w/term. A.T". (SantaLucia & Hicks 2004
// Table 1 restates the same totals as one initiation plus a terminal-AT
// penalty: 0.1+0.1 = 0.2 and 2.3-0.1 = 2.2 kcal/mol; -2.8-2.8 = -5.6 vs -5.7,
// and 4.1+2.8 = 6.9 e.u. The 1998 split gives the lower Tm by the 0.1 e.u.)
const INIT_GC = [0.1, -2.8];
const INIT_AT = [2.3, 4.1];

// Internal single mismatches, stacked against a Watson-Crick neighbour:
// [dH kcal/mol, dS cal/(K mol)], 1 M NaCl. Key as NN: top 5'->3', bottom 3'->5';
// exactly one of the two pairs is a mismatch.
// G.T: Allawi & SantaLucia 1997, Biochemistry 36:10581-10594.
// G.A: Allawi & SantaLucia 1998, Biochemistry 37:2170-2179.
// C.T: Allawi & SantaLucia 1998, Nucleic Acids Res 26:2694-2701.
// A.C: Allawi & SantaLucia 1998, Biochemistry 37:9435-9444.
// A.A, C.C, G.G, T.T: Peyret et al. 1999, Biochemistry 38:3468-3477.
// Compiled in SantaLucia & Hicks 2004, Annu Rev Biophys Biomol Struct 33:415-440.
// Transcribed from Biopython 1.81 Bio.SeqUtils.MeltingTemp.DNA_IMM1, which cites
// the same five papers. CHECKED line by line 2026-12-11 against the PDFs Chris
// supplied (msg 1a266187ac296c41), every value equal:
//   G.A  Biochemistry 37:2170 Table 4, 8 of 8;
//   C.T  Nucleic Acids Res 26:2694 Table 4, 8 of 8;
//   A.C  Biochemistry 37:9435 Table 4, pH 7.0 columns, 8 of 8;
//   A.A, C.C, G.G, T.T  Biochemistry 38:3468 Table 2, 16 of 16.
// G.T CHECKED 2026-12-11 against Biochemistry 36:10581 (bi962590c.pdf, Chris
// msg 1a266475516b126c) Table 5, 11 of 11 equal. GG/TT, GT/TG and TG/GT are
// tandem G.T stacks; tm() splits at two adjacent mismatches, so they are
// carried for completeness and never read.
// Every one of these papers says its parameters do not apply to a terminal OR
// PENULTIMATE mismatch; tm() trims terminal ones and takes the lower of the
// two readings for a penultimate one (header, conservative rule).
const IMM = {
    // G.T
    'AG/TT': [1.0, 0.9], 'AT/TG': [-2.5, -8.3], 'CG/GT': [-4.1, -11.7],
    'CT/GG': [-2.8, -8.0], 'GG/CT': [3.3, 10.4], 'GG/TT': [5.8, 16.3],
    'GT/CG': [-4.4, -12.3], 'GT/TG': [4.1, 9.5], 'TG/AT': [-0.1, -1.7],
    'TG/GT': [-1.4, -6.2], 'TT/AG': [-1.3, -5.3],
    // G.A
    'AA/TG': [-0.6, -2.3], 'AG/TA': [-0.7, -2.3], 'CA/GG': [-0.7, -2.3],
    'CG/GA': [-4.0, -13.2], 'GA/CG': [-0.6, -1.0], 'GG/CA': [0.5, 3.2],
    'TA/AG': [0.7, 0.7], 'TG/AA': [3.0, 7.4],
    // C.T
    'AC/TT': [0.7, 0.2], 'AT/TC': [-1.2, -6.2], 'CC/GT': [-0.8, -4.5],
    'CT/GC': [-1.5, -6.1], 'GC/CT': [2.3, 5.4], 'GT/CC': [5.2, 13.5],
    'TC/AT': [1.2, 0.7], 'TT/AC': [1.0, 0.7],
    // A.C
    'AA/TC': [2.3, 4.6], 'AC/TA': [5.3, 14.6], 'CA/GC': [1.9, 3.7],
    'CC/GA': [0.6, -0.6], 'GA/CC': [5.2, 14.2], 'GC/CA': [-0.7, -3.8],
    'TA/AC': [3.4, 8.0], 'TC/AA': [7.6, 20.2],
    // A.A, C.C, G.G, T.T
    'AA/TA': [1.2, 1.7], 'CA/GA': [-0.9, -4.2], 'GA/CA': [-2.9, -9.8],
    'TA/AA': [4.7, 12.9], 'AC/TC': [0.0, -4.4], 'CC/GC': [-1.5, -7.2],
    'GC/CC': [3.6, 8.9], 'TC/AC': [6.1, 16.4], 'AG/TG': [-3.1, -9.5],
    'CG/GG': [-4.9, -15.3], 'GG/CG': [-6.0, -15.8], 'TG/AG': [1.6, 3.6],
    'AT/TT': [-2.7, -10.8], 'CT/GT': [-5.0, -15.8], 'GT/CT': [-2.2, -8.4],
    'TT/AT': [0.2, -1.5],
};

// Owczarzy et al. 2004, Biochemistry 43:3537-3554, recommended monovalent
// correction: 1/Tm(Na) = 1/Tm(1 M) + (a*fGC - b) ln[Na+] + c (ln[Na+])^2,
// Tm in K, [Na+] in mol/L, fGC the duplex G+C fraction. Coefficients in 1/K,
// as transcribed in Biopython 1.81 salt_correction method 6.
// Coefficients CHECKED 2026-12-11 against Owczarzy et al., US 6,889,143 B2
// (IDT; the same authors and melting data), col. 29 Table II, row "6.8":
// m = 4.29 x 10^-5, k0 = -3.95 x 10^-5, b = 9.40 x 10^-6, and col. 30
// Equation 6.13: 1/Tm = 1/Tm0 + (4.29 fGC - 3.95) x 10^-5 ln([Na+]/[Na+]0)
// + 9.40 x 10^-6 (ln^2[Na+] - ln^2[Na+]0), reference [Na+]0 = 1.02 M (col. 29).
// Here the reference is the 1 M NN prediction, so the [Na+]0 terms vanish;
// ln 1.02 = 0.02, under 0.01 C. The paper itself, read 2026-12-11 from the PDF
// Chris supplied, prints the same three coefficients as its eq 22.
const OWCZARZY_A = 4.29e-5;
const OWCZARZY_B = 3.95e-5;
const OWCZARZY_C = 9.40e-6;

// Watson-Crick pairing (Watson & Crick 1953, Nature 171:737-738).
const COMP = { A: 'T', C: 'G', G: 'C', T: 'A' };

function lookup(table, top, bottom) {
    const key = top + '/' + bottom;
    if (key in table) return table[key];
    // the same stack read from the other strand
    const rev = key.split('').reverse().join('');
    if (rev in table) return table[rev];
    return null;
}

// dH (kcal/mol) and dS (cal/K mol) of one segment [lo, hi] whose two end
// positions are Watson-Crick pairs. Returns null when a stack has no parameter.
function segmentThermo(top, bot, lo, hi) {
    let dH = 0, dS = 0;
    for (const end of [lo, hi]) {
        const p = (top[end] === 'G' || top[end] === 'C') ? INIT_GC : INIT_AT;
        dH += p[0]; dS += p[1];
    }
    for (let i = lo; i < hi; i++) {
        const t = top[i] + top[i + 1];
        const b = bot[i] + bot[i + 1];
        const wc = COMP[top[i]] === bot[i] && COMP[top[i + 1]] === bot[i + 1];
        const p = lookup(wc ? NN : IMM, t, b);
        if (!p) return null;
        dH += p[0]; dS += p[1];
    }
    return { dH, dS };
}

// The hottest 1 M Tm the model can describe, in K: the Watson-Crick stack with
// the largest dH/dS (SantaLucia 1998 Table 2, GG/CC, 402.0 K), the limit of an
// infinite polymer of it. docs/PCR-ANNEAL-SPEC.md "What tm() refuses to score".
const TM_CEILING_K = Math.max(...Object.values(NN).map(([h, s]) => 1000.0 * h / s));

// null when the segment is not a duplex the two-state model can represent:
// dH >= 0, dS + R ln(Ct/4) >= 0, or a 1 M Tm past TM_CEILING_K. Several
// mismatch stacks (positive dH and dS) summed give 402921 C or 4595 C there.
function tmFromThermo(dH, dS, fGC, na, ct) {
    const denom = dS + R * Math.log(ct / 4.0);
    if (!(dH < 0 && denom < 0)) return null;
    const tm1M = 1000.0 * dH / denom;
    if (tm1M > TM_CEILING_K) return null;
    const lnNa = Math.log(na);
    const inv = 1.0 / tm1M + (OWCZARZY_A * fGC - OWCZARZY_B) * lnNa + OWCZARZY_C * lnNa * lnNa;
    return 1.0 / inv - KELVIN;
}

// opts: { na: mol/L, ct: mol/L }
function tm(seqA, seqB, opts = {}) {
    const na = opts.na ?? DEFAULT_NA_M;
    const ct = opts.ct ?? DEFAULT_CT_M;
    const top = String(seqA).toUpperCase();
    const tgt = String(seqB).toUpperCase();
    const n = Math.min(top.length, tgt.length);
    // bottom strand 3'->5', under top
    const bot = Array.from(tgt.slice(0, n), c => COMP[c] || '-');

    const isWC = i => COMP[top[i]] !== undefined && COMP[top[i]] === bot[i];
    const isMM = i => COMP[top[i]] !== undefined && bot[i] !== '-' && !isWC(i);

    // Split into runs: a run may hold single internal mismatches flanked by
    // Watson-Crick pairs; anything else (gap, N, two mismatches in a row)
    // ends it. Conservative rule: no credit across the break.
    const runs = [];
    let start = -1;
    for (let i = 0; i <= n; i++) {
        const ok = i < n && (isWC(i) || (isMM(i) && i > 0 && i < n - 1 && isWC(i - 1) && isWC(i + 1)));
        if (ok && start < 0) start = i;
        if (!ok && start >= 0) { runs.push([start, i - 1]); start = -1; }
    }

    let best = -Infinity;
    for (let [lo, hi] of runs) {
        // terminal mismatches get no stacking credit: trim to the last WC pair
        while (lo <= hi && !isWC(lo)) lo++;
        while (hi >= lo && !isWC(hi)) hi--;
        if (hi - lo < 1) continue;
        // penultimate mismatch: also read the segment with the end pair and
        // the mismatch frayed off, and keep the lower Tm (header)
        const los = [lo], his = [hi];
        for (let a = lo; a + 2 <= hi && isMM(a + 1); a += 2) los.push(a + 2);
        for (let b = hi; b - 2 >= lo && isMM(b - 1); b -= 2) his.push(b - 2);
        if (los.length === 1 && his.length === 1) {
            const t = segmentTm(top, bot, lo, hi, na, ct);
            if (t !== null && t > best) best = t;  // null: refused, skipped
            continue;
        }
        let low = Infinity;
        for (const a of los) for (const b of his) {
            const t = b - a < 1 ? null : segmentTm(top, bot, a, b, na, ct);
            low = Math.min(low, t === null ? -Infinity : t);
        }
        if (low > best) best = low;
    }
    return best;
}

// Tm of top[lo..hi] over bot[lo..hi], or null when refused (see header).
function segmentTm(top, bot, lo, hi, na, ct) {
    const th = segmentThermo(top, bot, lo, hi);
    if (!th) return null;
    let gc = 0;
    for (let i = lo; i <= hi; i++) if (top[i] === 'G' || top[i] === 'C') gc++;
    return tmFromThermo(th.dH, th.dS, gc / (hi - lo + 1), na, ct);
}

// ---------------------------------------------------------------------------
// LEGACY: CFS TmCalculator.run, verbatim (ConstructionFileSimulator commit
// 0e5cbb5, src/org/ucb/c5/constructionfile/simulators/TmCalculator.java:23,
// 29-42,50-79). Kept only to explain CFS's own thresholds; it is uncited and
// not the default. Adjustment = 60.0 is CFS's own fitted constant, source
// unknown, which is why tm() does not use it.

const Adjustment = 60.0;

function tmCFS(seqA, seqB) {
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

export { tm, tmCFS, NN, INIT_GC, INIT_AT, IMM, DEFAULT_NA_M, DEFAULT_CT_M };
