// Colour families for browsing by colour. A work belongs to the families that cover a fair part of it;
// works that are mostly ink, paper and greys belong to "ink".
export const COLOURS = ["red", "earth", "gold", "green", "teal", "blue", "violet", "rose", "ink"] as const;
export type Colour = (typeof COLOURS)[number];
export type Swatch = { hex: string; share: number };

const MIN_SHARE = 0.06;
const CHROMATIC = 0.12;

function familyOf(hex: string): Colour | null {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = (max - min) / 255;
  const light = (max + min) / 510;
  // greys, near-whites and near-blacks carry no hue worth browsing by
  if (chroma < CHROMATIC || light > 0.92 || light < 0.1) return null;
  let hue = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue < 15 || hue >= 345) return "red";
  if (hue < 45) return "earth";
  if (hue < 65) return "gold";
  if (hue < 160) return "green";
  if (hue < 200) return "teal";
  if (hue < 250) return "blue";
  if (hue < 290) return "violet";
  return "rose";
}

export function coloursOf(palette: Swatch[] | null | undefined): Colour[] {
  if (!palette?.length) return [];
  const shares = new Map<Colour, number>();
  for (const swatch of palette) {
    const family = familyOf(swatch.hex);
    if (family) shares.set(family, (shares.get(family) ?? 0) + swatch.share);
  }
  const chromatic = [...shares.values()].reduce((sum, share) => sum + share, 0);
  if (chromatic < 0.15) return ["ink"];
  return [...shares.entries()]
    .filter(([, share]) => share >= MIN_SHARE)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([family]) => family);
}
