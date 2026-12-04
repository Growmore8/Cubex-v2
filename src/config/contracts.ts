export function contractFor(category: string, symbol: string): number {
  if (symbol === "XAGUSD") return 5000;
  if (/^(XAU|XAG|XPT|XPD)/i.test(symbol)) return 100; // metals: symbol-based, beats any DB category
  if (category === "metals" || category === "commodities") return 100;
  if (category === "crypto") return 1;
  if (category === "stocks" || category === "indices") return 1;
  return 100000;
}