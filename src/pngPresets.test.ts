import { beforeEach, describe, expect, it } from 'vitest'
import { cellAt } from './fileFormats/pngCellInfo'
import { calcGridSize, extractGlyphs } from './fileFormats/pngImport'
import { defaultExportSettings, exportGlyphPosition, exportLayout, loadExportSettings, saveExportSettings } from './pngExportLayout'
import { applyExportPreset, deletePngPreset, exportPreset, loadPngPresets, savePngPreset } from './pngPresets'

const settings = {
  ...defaultExportSettings(3), scale: 3, gapX: 1, gapY: 4, borderX: 2, borderY: 1,
  fg: '#fedcba', bg: '#123456', bgTransparent: true, divisionColor: '#445566', borderColor: '#776655',
}
const fromExport = exportPreset(settings, 8, 12, 'zx')
const fromImport = {
  layout: { ...fromExport.layout, scale: 2 }, cols: 8, codepage: 'cp437' as const, mappingText: 'A£B',
}

describe('shared PNG presets', () => {
  beforeEach(() => localStorage.clear())

  it('restores named snapshots independently of the last export', () => {
    savePngPreset(' Wide ', fromExport)
    savePngPreset('Compact', fromImport)
    const last = defaultExportSettings(32)
    saveExportSettings(last)
    const list = loadPngPresets()
    expect(list.map(p => p.name)).toEqual(['Compact', 'Wide'])
    expect(applyExportPreset(last, list[1])).toEqual(settings)
    expect(loadExportSettings(32)).toEqual(last)
    expect(deletePngPreset('Wide')).toEqual([list[0]])
    expect(loadPngPresets()).toEqual([list[0]])
  })

  it('uses the current palette when a preset was created during import', () => {
    const [preset] = savePngPreset('Import', fromImport)
    const current = defaultExportSettings(16)
    expect(applyExportPreset(current, preset)).toEqual({
      ...current, cols: 8, scale: 2, gapX: 1, gapY: 4, borderX: 2, borderY: 1,
    })
  })

  it('preserves settings specific to the other dialog on replacement', () => {
    savePngPreset('Sheet', fromExport)
    const imported = savePngPreset('sheet', fromImport)
    expect(imported).toHaveLength(1)
    expect(imported[0]).toMatchObject({ ...fromImport, colors: fromExport.colors })
    savePngPreset('Sheet', fromExport)
    expect(loadPngPresets()[0]).toMatchObject({ ...fromExport, codepage: 'cp437', mappingText: 'A£B' })
  })

  it('keeps selected import ink across export saves and can switch back to Auto', () => {
    savePngPreset('Sheet', { ...fromImport, inkColor: 0 })
    expect(savePngPreset('Sheet', fromExport)[0].inkColor).toBe(0)
    expect(savePngPreset('Sheet', { ...fromImport, inkColor: null })[0].inkColor).toBeNull()
    expect(() => savePngPreset('Bad', { ...fromImport, inkColor: -1 })).toThrow()
  })

  it('remembers an import that keeps colors and its background', () => {
    savePngPreset('Sheet', { ...fromImport, keepColors: true, background: -1 })
    expect(savePngPreset('Sheet', fromExport)[0]).toMatchObject({ keepColors: true, background: -1 })
    expect(savePngPreset('Sheet', { ...fromImport, keepColors: false, background: null })[0])
      .toMatchObject({ keepColors: false, background: null })
    expect(() => savePngPreset('Bad', { ...fromImport, background: -2 })).toThrow()
  })

  it('aligns the import grid, hover and extraction with scaled exports even at one-pixel gaps', () => {
    savePngPreset('Scaled', fromExport)
    const { layout } = loadPngPresets()[0]
    const page = exportLayout(6, 8, 12, settings)
    const grid = calcGridSize(page.imgW, page.imgH, layout)
    expect(grid).toEqual({ cols: 3, rows: 2, total: 6 })
    const { x, y } = exportGlyphPosition(page, 5, settings)
    expect(cellAt(x, y, layout, grid)).toBe(5)
    expect(cellAt(x - 1, y, layout, grid)).toBeNull()
    const data = new Uint8ClampedArray(page.imgW * page.imgH * 4)
    data[((y + 1) * page.imgW + x + 1) * 4 + 3] = 255
    const result = extractGlyphs({ width: page.imgW, height: page.imgH, data } as ImageData, layout)
    expect([...result.populated]).toEqual([5])
    expect(result.fontData[5 * 12]).toBe(128)
  })

  it('ignores invalid stored entries and rejects invalid settings', () => {
    localStorage.setItem('ch8ter-png-presets', '{')
    expect(loadPngPresets()).toEqual([])
    localStorage.setItem('ch8ter-png-presets', JSON.stringify([
      null, {}, { ...fromExport, name: 'Broken', layout: { ...fromExport.layout, scale: 0 } },
      { ...fromExport, name: 'OK' },
    ]))
    expect(loadPngPresets().map(p => p.name)).toEqual(['OK'])
    expect(() => savePngPreset(' ', fromImport)).toThrow()
    expect(() => savePngPreset('Bad', { ...fromImport, cols: 0 })).toThrow()
  })
})
