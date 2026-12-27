export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;
export const mmToPt = (mm: number): number => (mm * PT_PER_INCH) / MM_PER_INCH;
export const ptToMm = (pt: number): number => (pt * MM_PER_INCH) / PT_PER_INCH;
/** 表示専用の丸め。計算には使わない。 */
export const roundMm = (mm: number, digits = 1): number => Number(mm.toFixed(digits));
export const newId = (): string => crypto.randomUUID();
