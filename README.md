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
- All processing is done locally in your browser. GIF encoding is included in gif.js and requires no third-party service. It uses a 256-colour palette and a 320-pixel-wide output.

Camera access requires HTTPS or localhost. Rear-camera selection relies on available device cameras and browser support. Fullscreen may vary across mobile browsers. The handwritten font uses the browser's installed cursive font. Camera capture requires permission; you can test with uploaded photos without a camera.

## Portrait-only camera and classic print
The camera uses an upright 3:4 preview, and all printed photos use the classic 4:3 ratio. Landscape and the orientation dropdowns have been removed. The original camera/upload image is retained in memory up to 1600px on its longest edge for accurate framing.

Fit full view is the default, keeping the entire native feed with a soft background when the source and output shapes differ. Fill crops the edges. The front/rear camera is requested without forced sensor dimensions. Browser camera APIs cannot restore a blocked or hardware-cropped field of view. The source resolution is shown during capture. PNG/GIF use the same selected framing and 4:3 photo output.
