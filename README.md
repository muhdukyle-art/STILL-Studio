# Still — Studio edition
An upgraded, single-person version of the original photobooth. The vintage design, original caption/colour options, floral pattern, camera stop button and local-only photo processing remain. The download source code link was removed.

## Open in VS Code
1. Extract the ZIP and open the still-studio folder in VS Code.
2. With the Live Server extension installed, right-click index.html and choose Open with Live Server.
3. Allow camera access. No Firebase, npm, account or backend is required.

## Upload to GitHub Pages
Upload **index.html, style.css, script.js, gif.js** together to the root of your existing GitHub repository. Replace the old index.html. Do not upload the ZIP itself. Your existing GitHub Pages deployment will update after the commit. Keep all four files at the same level.

## Features
- Welcome, layout, capture, decorate and download screens; use the top navigation to revisit steps.
- Classic three/four/six-photo strips, two- and six-cut grids and a single-photo Polaroid.
- Camera start/stop, front/rear camera selection, mirroring, countdown, fullscreen where supported, original generated shutter/countdown audio and brightness/contrast.
- Upload existing images, retake/replace individual images, rearrange by drag-and-drop or arrow buttons.
- Original colour and pattern controls, flower, Sakura, film, ribbon and doodles; import a transparent PNG overlay.
- Adjustable frame width, caption font, date format, movable/resizable/removable stickers.
- PNG export uses the same drawing routine as preview so the designs match. Animated GIF exports a looping slideshow of individual captured photos, with selected filter, background, caption and date; it is not a live video recording. Full-strip PNG overlay and movable stickers are omitted from the GIF because the aspect ratio differs.
- All processing is done locally in your browser. GIF encoding is included in gif.js and requires no third-party service. It uses an adaptive 256-colour palette for each frame, error-diffusion dithering and an 800-pixel-wide output.

Camera access requires HTTPS or localhost. Rear-camera selection relies on available device cameras and browser support. Fullscreen may vary across mobile browsers. The handwritten font uses the browser's installed cursive font. Camera capture requires permission; you can test with uploaded photos without a camera.

## Photo orientation
Choose Landscape (16:9) or Portrait (4:3) in the layout screen or camera controls. Both selectors stay synchronized. Landscape remains 16:9. Portrait uses the same classic 4:3 framing for the camera preview, photo thumbnails, layout cards, PNG and GIF. The phone can remain upright. The original camera/upload image is kept in memory up to 1600px on its longest edge, so changing orientation recrops rather than permanently discarding the original image. Camera resolution is requested as a preference; actual sensor dimensions depend on the device. This changes output framing, not physical device rotation.

## Portrait camera framing
Portrait (4:3) matches the classic print ratio. Fill is the default in both modes, making the preview and export match without blurred side panels. Fit keeps the entire native feed and fills any gaps with a soft background. Fill crops the edges. The front/rear camera is requested without forced sensor dimensions, reducing device-specific cropping from incompatible constraints. Browser camera APIs cannot restore a field of view already cropped by the hardware or operating system. The source resolution is shown while the camera is active. PNG and GIF use the selected framing, too. 

## iPhone-safe exports and recovery
PNG and GIF exports open in an in-page preview with Close, Download, and (where the browser supports file sharing) Share / Save. Closing the preview returns to the existing photo session. Download opens a separate tab if the browser chooses to show the file. Before showing an export, the app stores a temporary tab-scoped recovery checkpoint on the device using IndexedDB, with sessionStorage fallback where available. If Safari reloads the page after viewing an export, the checkpoint restores the photos, layout, colours, filter, caption, frame image and stickers. Checkpoints expire after 24 hours (cleaned on subsequent use) and are deleted when Reset or New session is selected. No files are uploaded. Browsers that block or clear local storage may be unable to recover a session; the in-page preview still avoids navigating away.
