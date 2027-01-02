// Root component — manages the MDI window layout for font panes, editors, and previews.

import './app.css'
import { Fragment } from 'preact'
import { useState } from 'preact/hooks'
import { GlyphEditor } from './panes/GlyphEditor'
import { FontPane } from './panes/FontPane'
import { BasePane } from './components/BasePane'
import { editorTitle } from './components/EditorTitle'
import { AppPane, AppTitleActions } from './panes/AppPane'
import { FontStatusBar } from './components/FontStatusBar'
import { fonts, activeFontId, removeFont, previews, closePreview, storedFocusedId, storedPreviews, containers, removeContainer, unsavedContainerFonts, archives, removeArchive, openLibraries, libraryWindowId, closeLibrary, closePinnedEditor, workspaceEpoch, variantWindowId } from './store'
import { raiseWindow, getZIndex } from './windowStack'
import { FolderArchive, LibraryBig } from 'lucide-preact'
import { AppIcon, ContainerIcon, EditGlyphIcon, PreviewIcon, RestyleIcon } from './components/icons'
import { FontIcon } from './components/FontIcon'
import { PreviewPane } from './panes/PreviewPane'
import { VariantPane } from './panes/VariantPane'
import { ContainerPane, ContainerStatusBar } from './panes/ContainerPane'
import { ArchivePane, ArchiveStatusBar } from './panes/ArchivePane'
import { LibraryPane } from './panes/LibraryPane'
import { LIBRARIES } from './library'
import { ConfirmActionDialog } from './dialogs/ConfirmActionDialog'
import { ConfirmDialog } from './dialogs/ConfirmDialog'
import { sampleTexts } from './sampleTexts'
import { findBackground, backgroundId } from './backgrounds'
import { Starfield } from './components/Starfield'

function setFocus(id: string) {
  storedFocusedId.value = id
  raiseWindow(id)
}

export function App() {
  const [confirmClose, setConfirmClose] = useState<{ fontId: string; font: typeof allFonts[0] } | null>(null)
  const [confirmContainerClose, setConfirmContainerClose] = useState<{ id: string; name: string; message: string } | null>(null)

  const allFonts = fonts.value
  const workspaceBackground = findBackground(backgroundId.value)

  function focusFont(windowId: string, fontId: string) {
    setFocus(windowId)
    activeFontId.value = fontId
  }

  function handleClose(fontId: string) {
    const font = allFonts.find(f => f.id === fontId)
    if (font?.dirty.value) {
      setConfirmClose({ fontId, font })
      return
    }
    removeFont(fontId)
  }

  function handleCloseContainer(id: string, name: string) {
    const unsaved = unsavedContainerFonts(id)
    if (!unsaved.length) return removeContainer(id)
    const count = unsaved.length === 1 ? 'one font' : `${unsaved.length} fonts`
    setConfirmContainerClose({
      id, name,
      message: `This will discard changes to ${count}.\n\n${unsaved.join('\n')}`,
    })
  }

  return (
    <div
      class={`relative w-screen h-screen overflow-hidden ${workspaceBackground.style ? '' : 'bg-gray-200'}`}
      style={workspaceBackground.style ?? undefined}
    >
      {workspaceBackground.animation === 'starfield' && <Starfield />}
      {/* Keyed by the workspace epoch: importing a workspace remounts every window, so
          panes that keep their own state (position, preview text, zoom) pick up the import */}
      <Fragment key={workspaceEpoch.value}>
      {/* App pane */}
      <BasePane
        kind="workspace" title={{ text: 'Ch8ter', detail: 'Online Bitmap Font Editor' }} titleActions={<AppTitleActions />}
        windowId="ch8ter"
        initialX={16}
        initialY={16}
        initialW={Math.min(420, window.innerWidth - 32)}
        zIndex={getZIndex('ch8ter')}
        icon={<AppIcon size={22} />}
        iconLabel="Ch8ter"
        onFocus={() => setFocus('ch8ter')}
      >
        <AppPane />
      </BasePane>

      {/* Per-font: Glyph Editor + Font windows */}
      {allFonts.map((font, i) => (
        <Fragment key={font.id}>
          {/* Pinned editors: each fixed on one glyph, left behind by a double-click */}
          {font.pinnedEditors.value.map((ed, k) => (
            <BasePane
              key={ed.id}
              kind="glyph" title={() => editorTitle(font, ed.glyph)}
              windowId={ed.id}
              initialX={46 + i * 30 + k * 30}
              initialY={150 + i * 30 + k * 30}
              initialW={380}
              initialH={440}
              resizable
              zIndex={getZIndex(ed.id)}
              icon={<EditGlyphIcon size={22} />}
              onFocus={() => focusFont(ed.id, font.id)}
              onClose={() => closePinnedEditor(font, ed.id)}
            >
              <GlyphEditor font={font} glyph={ed.glyph} />
            </BasePane>
          ))}

          {/* Tracking editor: follows the last-clicked glyph */}
          {font.editorOpen.value && (
            <BasePane
              key={font.trackerId.value}
              kind="glyph" title={() => editorTitle(font)}
              windowId={font.trackerId.value}
              initialX={16 + i * 30}
              initialY={120 + i * 30}
              initialW={380}
              initialH={440}
              resizable
              zIndex={getZIndex(font.trackerId.value)}
              icon={<EditGlyphIcon size={22} />}
              onFocus={() => focusFont(font.trackerId.value, font.id)}
              onClose={() => { font.editorOpen.value = false }}
            >
              <GlyphEditor font={font} />
            </BasePane>
          )}

          <BasePane
            kind="font" title={() => ({ text: `Font — ${font.fileName.value}`, detail: `(${font.spacing.value})` })}
            windowId={`grid-${font.id}`}
            initialX={444 + i * 30}
            initialY={16 + i * 30}
            initialW={700}
            initialH={600}
            resizable
            statusBar={<FontStatusBar font={font} />}
            zIndex={getZIndex(`grid-${font.id}`)}
            icon={<FontIcon font={font} />}
            iconLabel={font.fileName.value}
            onFocus={() => focusFont(`grid-${font.id}`, font.id)}
            onClose={() => handleClose(font.id)}
          >
            <div class="p-3 h-full">
              <FontPane font={font} />
            </div>
          </BasePane>

          {font.variant.value && (
            <BasePane
              kind="variant" title={() => ({ text: 'Restyle Font', detail: `— ${font.fileName.value}` })}
              windowId={variantWindowId(font)}
              initialX={Math.max(8, Math.min(90 + i * 30, window.innerWidth - 868))}
              initialY={90 + i * 30}
              initialW={Math.min(860, window.innerWidth - 16)}
              initialH={Math.min(580, window.innerHeight - 106)}
              resizable
              zIndex={getZIndex(variantWindowId(font))}
              icon={<RestyleIcon size={22} />}
              onFocus={() => focusFont(variantWindowId(font), font.id)}
              onClose={() => { font.variant.value = null }}
            >
              <VariantPane font={font} />
            </BasePane>
          )}
        </Fragment>
      ))}

      {/* Archive windows: pick files out of an LHA/ZIP/RAR/ISO */}
      {archives.value.map((a, i) => (
        <BasePane
          key={a.id}
          kind="archive" title={{ text: `Archive — ${a.fileName}` }}
          windowId={a.id}
          initialX={180 + i * 30}
          initialY={70 + i * 30}
          initialW={460}
          initialH={340}
          resizable
          statusBar={<ArchiveStatusBar win={a} />}
          zIndex={getZIndex(a.id)}
          icon={<FolderArchive size={22} />}
          iconLabel={a.fileName}
          onFocus={() => setFocus(a.id)}
          onClose={() => removeArchive(a.id)}
        >
          <ArchivePane win={a} />
        </BasePane>
      ))}

      {/* Library windows: browse fonts on the web */}
      {LIBRARIES.filter(library => openLibraries.value.includes(library.id)).map((library, i) => (
        <BasePane
          key={library.id}
          kind="library" title={{ text: library.name }}
          windowId={libraryWindowId(library.id)}
          initialX={Math.max(8, Math.min(40 + i * 30, window.innerWidth - 644))}
          initialY={110 + i * 30}
          initialW={Math.min(636, window.innerWidth - 16)}
          initialH={Math.max(320, Math.min(630, window.innerHeight - 126))}
          resizable
          zIndex={getZIndex(libraryWindowId(library.id))}
          icon={<LibraryBig size={22} />}
          onFocus={() => setFocus(libraryWindowId(library.id))}
          onClose={() => closeLibrary(library.id)}
        >
          <LibraryPane source={library} />
        </BasePane>
      ))}

      {/* Container windows */}
      {containers.value.map((c, i) => (
        <BasePane
          key={c.id}
          kind="container" title={{ text: `Container — ${c.fileName}` }}
          windowId={`container-${c.id}`}
          initialX={200 + i * 30}
          initialY={80 + i * 30}
          initialW={Math.min(640, window.innerWidth - 24)}
          initialH={Math.min(460, window.innerHeight - 24)}
          resizable
          statusBar={<ContainerStatusBar container={c} />}
          zIndex={getZIndex(`container-${c.id}`)}
          icon={<ContainerIcon size={22} />}
          onFocus={() => setFocus(`container-${c.id}`)}
          onClose={() => handleCloseContainer(c.id, c.fileName)}
        >
          <ContainerPane container={c} />
        </BasePane>
      ))}

      {/* Preview windows */}
      {previews.value.map((p, i) => {
        const sp = storedPreviews.value.find(s => s.id === p.id)
        const pFont = allFonts.find(f => f.id === (sp?.selectedFontId ?? p.fontId)) ?? allFonts[0]
        const [gi, ii] = (sp?.textKey ?? '0-0').split('-').map(Number)
        const sampleName = sampleTexts[gi]?.items[ii]?.name ?? ''
        return (
        <BasePane
          key={p.id}
          kind="preview" title={{
            text: pFont ? `Preview Text — ${pFont.fileName.value}` : 'Preview Text',
            detail: sampleName && `— ${sampleName}`,
          }}
          windowId={p.id}
          initialX={200 + i * 30}
          initialY={100 + i * 30}
          initialW={600}
          initialH={450}
          resizable
          zIndex={getZIndex(p.id)}
          icon={<PreviewIcon size={22} />}
          onFocus={() => setFocus(p.id)}
          onClose={() => closePreview(p.id)}
        >
          <PreviewPane previewId={p.id} initialFontId={p.fontId} />
        </BasePane>
        )
      })}
      </Fragment>
      {confirmClose && (
        <ConfirmDialog
          font={confirmClose.font}
          onConfirm={() => { removeFont(confirmClose.fontId); setConfirmClose(null) }}
          onCancel={() => setConfirmClose(null)}
        />
      )}
      {confirmContainerClose && (
        <ConfirmActionDialog
          title={`Close ${confirmContainerClose.name} and its fonts?`}
          message={confirmContainerClose.message}
          confirmLabel="Close without saving"
          onConfirm={() => {
            removeContainer(confirmContainerClose.id)
            setConfirmContainerClose(null)
          }}
          onCancel={() => setConfirmContainerClose(null)}
        />
      )}
    </div>
  )
}
