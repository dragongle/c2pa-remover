# C2PA Remover for Chrome

Inspect, read and remove C2PA provenance metadata from images and videos locally in your browser.

![C2PA Remover extension preview](docs/preview.svg)

Clean, private, and local-first: inspect provenance signals, understand what is inside a file, and export a cleaned copy without uploading the original.

## Related tool

For pixel-level watermark removal and additional browser-based processing, visit [SynthID Remover](http://synthidremover.me/).

## What it does

- Detects C2PA/JUMBF signals in PNG, JPEG, WebP, MP4 and MOV files.
- Reads detected container types, offsets and printable manifest signals.
- Removes C2PA metadata without sending files to a server.
- Handles multiple files in one batch and downloads cleaned results with a new filename.
- Keeps the original file untouched.

This extension removes C2PA metadata. It does not remove pixel-level invisible watermarks such as SynthID.

## Install locally

1. Run `npm install`.
2. Run `npm run build`.
3. Open `chrome://extensions`.
4. Enable **Developer mode**.
5. Choose **Load unpacked** and select the `dist` folder.

## Privacy

All file inspection and removal happens in the extension popup. The extension has no host permissions and does not upload, store or share file contents.

## Important limitations

C2PA is container metadata, not the same thing as a visible watermark or SynthID pixel signal. Removing a manifest can invalidate its signature and provenance chain. Only remove provenance from files you own or are authorized to modify.
