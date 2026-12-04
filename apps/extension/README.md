# MeetScribe AI — Chrome & Microsoft Edge Side-Panel Extension

This workspace (`@meetscribe/extension`) packages MeetScribe AI as a Chromium **Manifest V3 Side-Panel Extension** that sits directly beside Google Meet, Zoom Web, Microsoft Teams, or Webex tabs.

## Build the Extension

From the repository root:

```powershell
npm run build --workspace=@meetscribe/extension
```

The unpacked Chrome/Edge extension output is written to `apps/extension/dist`.

## Load in Google Chrome

1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** and select:
   `apps/extension/dist`
4. Open any Google Meet / Zoom / Teams tab and click the **MeetScribe AI** toolbar icon to open the Side Panel.

## Load in Microsoft Edge

1. Open `edge://extensions`
2. Enable **Developer mode** (left sidebar toggle)
3. Click **Load unpacked** and select:
   `apps/extension/dist`
4. Open a meeting tab and click the **MeetScribe AI** toolbar icon to dock the Side Panel alongside the call.
