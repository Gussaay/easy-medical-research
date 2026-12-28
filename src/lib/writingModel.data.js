// The library's writing numbers are kept in the private library store with the library itself
// (Dr Qusay, 28 Dec 2026: "Keep numbers private"), not in this public code. The preview and
// deploy builds write them here from that store (scripts/writing/norms-to-data.mjs). Without
// them, as here, the writing model gives the same advice with no library numbers in it.
export const NORMS = { source: null, introduction: {}, discussion: {}, abstract: {}, sections: {} };
