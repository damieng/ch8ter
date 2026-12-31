import { useState } from 'preact/hooks'
import { Button } from '../components/Controls'
import { DialogOverlay } from '../components/DialogOverlay'
import { DialogHeader, DialogActions } from '../components/DialogHeader'
import { TextField, submitFields } from '../components/Fields'

/** Ask for the web address of a font file to open. */
export function OpenUrlDialog({ onOpen, onClose }: { onOpen: (url: string) => void; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const error = /^\s*https?:\/\/\S+\s*$/i.test(url) ? undefined : 'Enter an address that starts with http:// or https://'

  function open() {
    onClose()
    onOpen(url)
  }

  return (
    <DialogOverlay onClose={onClose} label="Open Web Address">
      <form noValidate onSubmit={submitFields(open)} class="bg-white rounded-lg shadow-2xl border border-gray-300 flex flex-col w-[480px]">
        <DialogHeader title="Open Web Address" />
        <div class="p-5 [--label-width:5rem]">
          <TextField label="Address" value={url} onChange={setUrl} error={error} technical
            placeholder="https://example.com/font.bdf"
            hint="The site has to allow other sites to read its files. If it does not, download the file and open it from your computer." />
        </div>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button intent="primary" type="submit">Open</Button>
        </DialogActions>
      </form>
    </DialogOverlay>
  )
}
