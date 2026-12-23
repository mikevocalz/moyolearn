// build.mjs — panel icon generator for <ViroIcon>.
//
// HISTORY: v1 rendered a signed-distance-field atlas sampled by a custom Viro
// shaderModifier. On-device the icons came out INVISIBLE — the surface-stage
// modifier ran before diffuse_color held the atlas sample, so alpha resolved to
// 0 everywhere. Rather than chase Viro's shader-pipeline ordering blind, this
// v2 uses the one path we KNOW renders on the PICO: plain <ViroImage> PNGs (the
// same component that draws the Pokémon artwork). No atlas, no UV rects, no
// custom material, no shader.
//
// For each icon × tint it rasterises the lucide-react-native (ISC) SVG with the
// stroke recoloured, and writes a transparent PNG. ViroIcon require()s the map.
//
// Run from repo root:  node tooling/icon-atlas/build.mjs
import sharp from 'sharp'
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const LUCIDE = join(ROOT, 'node_modules/lucide-react-native/dist/cjs/icons')
const OUT_DIR = join(ROOT, 'packages/ui/xr/premium/icon-atlas')
const PNG_DIR = join(OUT_DIR, 'png')

// Curated panel/flyout icon set (kebab-case lucide names). Add here to grow it.
const ICONS = [
  // MoyoLearn's tool rail — every one of these is a ViroButton in the left
  // panel, so each needs its own PNG per state. ViroButton takes an IMAGE and
  // nothing else (source / hoverSource / clickSource); there is no text.
  'pencil',
  'highlighter',
  'eraser',
  'undo-2',
  'redo-2',
  'trash-2',
  // The tutor room's own keys (packages/app/features/tutor/xr-room).
  'maximize-2',
  'minimize-2',
  'mic',
  'square',
  'log-out',
  'locate-fixed',
  'ellipsis',
  'lightbulb',
  'check',
  // poke-xr's original panel set, kept so the vendored component still finds
  // every icon it references.
  'x',
  'chevron-up',
  'chevron-down',
  'chevron-left',
  'chevron-right',
  'scan',
  'camera',
  'sparkles',
  'rotate-ccw',
  'search',
  'play',
  'pause',
  'footprints',
  'swords',
  'zap',
]

/*
  Panel palette. White = default, amber = hover/active, muted = disabled.
  Kept as poke-xr's three tints rather than MoyoLearn's semantic tokens: the
  vendored panel's own chrome is built against these names, and a fourth tint
  would be a second source of truth for the same three states.
*/
// `ink` and `light` are the tutor room's, for its light and yellow keys and for
// its dark ones: `packages/ui/xr/room-palette.ts`, which has no pure white.
const TINTS = { white: '#FFFFFF', amber: '#F2B705', muted: '#8A8474', ink: '#171614', light: '#F3F1F6' }
// Stop is a solid square everywhere a child has met it.
const FILLED = new Set(['square'])
const SIZE = 128 // px per icon PNG (supersampled vs the ~48px on-panel size)

/*
  Each lucide file is run with a stand-in for its imports, rather than matched
  as text: the package has changed that text twice. A renamed icon's old file
  only re-exports the new one, which the stand-in follows.
*/
function loadIconNode(name) {
  let node
  const load = (file) => {
    const module = { exports: {} }
    const need = (id) => (id.includes('createLucideIcon') ? () => null : load(id.replace(/^\.\/|\.js$/g, '')))
    // eslint-disable-next-line no-new-func
    Function('module', 'exports', 'require', readFileSync(join(LUCIDE, `${file}.js`), 'utf8'))(module, module.exports, need)
    node ??= module.exports.__iconNode
    return module.exports
  }
  load(name)
  if (!node) throw new Error(`no icon node for "${name}"`)
  return node
}

function buildSvg(nodeArray, stroke, fill = 'none') {
  const els = nodeArray
    .map(([tag, attrs]) => {
      const a = Object.entries(attrs)
        .filter(([k]) => k !== 'key')
        .map(([k, v]) => `${k}="${v}"`)
        .join(' ')
      return `<${tag} ${a}/>`
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 24 24" fill="${fill}" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${els}</svg>`
}

async function main() {
  /* Parsed before anything is deleted, so a changed lucide format loses no art. */
  const nodes = new Map(ICONS.map((name) => [name, loadIconNode(name)]))
  rmSync(PNG_DIR, { recursive: true, force: true })
  mkdirSync(PNG_DIR, { recursive: true })

  for (const name of ICONS) {
    const node = nodes.get(name)
    for (const [tint, hex] of Object.entries(TINTS)) {
      const svg = buildSvg(node, hex, FILLED.has(name) ? hex : 'none')
      await sharp(Buffer.from(svg)).resize(SIZE, SIZE, { fit: 'fill' }).png().toFile(join(PNG_DIR, `${name}-${tint}.png`))
    }
    console.log(`icon ✓ ${name}`)
  }

  // Static require map — ViroImage needs literal require() calls, so emit them.
  const tintKeys = Object.keys(TINTS)
  const names = ICONS.map((n) => `'${n}'`).join(' | ')
  const entries = ICONS.map((name) => {
    const perTint = tintKeys
      .map((t) => `    ${t}: require('./png/${name}-${t}.png'),`)
      .join('\n')
    return `  '${name}': {\n${perTint}\n  },`
  }).join('\n')

  const ts = `// AUTO-GENERATED by tooling/icon-atlas/build.mjs — do not edit.
// Tinted lucide icon PNGs for <ViroIcon> (rendered via <ViroImage>).
export type IconName = ${names}
export type IconTint = ${tintKeys.map((t) => `'${t}'`).join(' | ')}

export const ICON_PNG: Record<IconName, Record<IconTint, number>> = {
${entries}
}
`
  writeFileSync(join(OUT_DIR, 'icons.ts'), ts)
  console.log(`\n${ICONS.length} icons × ${tintKeys.length} tints → ${PNG_DIR}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
