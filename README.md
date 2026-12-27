# Home Hub

A touch panel for lights and audio, for a Surface Pro that is always on.

**Status:** in use. Philips Hue and Yamaha MusicCast work with real devices; the panel runs from its own account through the install script; starting after a reboot is not yet tested.

## Try it

Needs Node.js 26 or newer (`winget install OpenJS.NodeJS.LTS`).

```powershell
npm install
```

```powershell
npm run dev
```

Open <http://127.0.0.1:5173> in Edge. Press F11 for full screen. This uses demo devices.

- Hold the **cog** for one second to open setup, with a subject for each part on the left. The **power symbol** turns everything off.
- The weather is demo data until you search for your town in setup. Tap it on the home screen for the next 6 hours (with wind), 5 days, and a rain radar: [KNMI](https://dataplatform.knmi.nl/dataset/radar-forecast-2-0)'s forecast for the next two hours over satellite imagery ([EOxCloudless](https://cloudless.eox.at) by [EOX](https://eox.at), contains modified Copernicus Sentinel data 2016 & 2017) with [Kadaster](https://www.pdok.nl) place names, all CC BY 4.0. Drag along the graph to move through time.
- Setup has demo controls to take the Kitchen offline and to make the next command fail.

To run it the way the panel does (built files, one process):

```powershell
npm run build
```

```powershell
npm start
```

Then open <http://127.0.0.1:8787>. This talks to real devices; `npm run demo` does the same with demo devices.

## Connect the Hue Bridge

1. Start with `npm start` (or use the installed panel).
2. Hold the **cog**, then tap **Search for bridge**. If nothing shows up (Windows Firewall can block the search), type the bridge's IP address, found in the Hue app under the bridge's settings, and tap **Check**.
3. Press the round button on the bridge, then tap **Pair**.

Your Hue rooms appear as tiles, with their scenes. Which tiles are on the dashboard, their order and their size are set on the dashboard itself (see **Arrange the dashboard**). Changes made in the Hue app show on the panel by themselves. A Hue zone whose lamps are all in one room appears as a small button on that room's tile, with its own dimmer and scenes on the room screen. A zone spanning several rooms gets its own tile, marked **Zone**. Hide any you do not want.

The bridge's certificate is remembered at pairing and every later connection must present the same one. If it changes (new bridge, or a firmware update that renews it), setup asks you to pair again. Optionally, put Signify's Hue root certificate (from the [Hue developer site](https://developers.meethue.com), account needed) in the data folder as `hue-ca.pem`; pairing then also checks the bridge against it.

The key is stored in the data folder of the account that paired. The installed panel keeps its own in `C:\HomeHub\data`, so pair once more there.

## Connect Yamaha MusicCast speakers

1. Start with `npm start` (or use the installed panel). The speakers must be set up in the MusicCast app first.
2. Hold the **cog**, tap **Search for speakers**, then **Add** for each one. If a speaker is not found, type its IP address and tap **Check**.
3. A speaker joins the room with the same name automatically. Under **Rooms** you can choose another room, or **Own tile** to keep it out of the Hue tiles.

The music card on a room tile turns the speaker on or off, has a volume bar with mute while it is on, and shows the song or station the speaker reports, Spotify Connect included, with the cover art when the speaker has it.

Radio stations saved as **presets** for Net Radio in the MusicCast app appear as buttons on the room screen.

The panel controls power, volume, input and grouping ("Also play in"). The loudest volume it will set is under **Limits**. A new group can take a few minutes on some models.

Speakers report changes over UDP (port 41100). If Windows Firewall asks about Node.js, allow it on private networks; without that the panel still updates every 30 seconds, and the search may find nothing. The install script adds the rule for the panel.

## Arrange the dashboard

Hold the **pencil** for a second. Drag a tile to move it (the others make way), drag its bottom right corner to make it larger or smaller, or remove it with the trash can. **Add tile** brings removed ones back. **Done** saves. The grid is 4 columns by 6 rows (a tile one row high shows just the essentials); with more tiles than fit, all rows get lower instead of scrolling.

## Sun and top bar

A **Sun** tile shows the sun (or the moon at night) on its way between sunrise and sunset in the town chosen for the weather. Move, resize or remove it like any tile. In setup, under **Top bar**, you can also (or instead) show the next sunrise and sunset in the top bar. Tap it for the day's arc, daylight compared with yesterday, twilight, golden hour, UV index, the moon's phase and the coming days. Under **Waste collection** you choose whether collection days show in the top bar, in the calendar, or both.

## Calendar

In setup, under **Calendar**, add one or more calendars with a name, a colour and their private iCal address. For Google Calendar, on a computer: Settings, pick the calendar, **Integrate calendar**, copy the **Secret address in iCal format** ([help](https://support.google.com/calendar/answer/37648)). Anyone with that address can read the calendar, so it is kept in `data/secrets.json`; you can reset it in Google at any time. Public calendars work too, with their public iCal address; Dutch holidays are at `https://calendar.google.com/calendar/ical/nl.dutch%23holiday%40group.v.calendar.google.com/public/basic.ics`. The panel only reads, and checks every 10 minutes.

The dashboard gets a calendar tile with the next events and your waste collection days. Tap the tile title for the coming weeks. Move, resize or remove it like any tile.

## Waste collection (Almere)

In setup, under **Waste collection**, enter your postcode and house number. The dashboard then shows the next collection, highlights it the day before (also on the idle screen) and lists the coming ones when tapped. Dates come from Ximmio, the supplier of the gemeente's calendar. It is not a documented public API, so it may change. Your address stays in the data folder.

## Set up the panel (start on boot, full-screen Edge)

1. The installer creates a standard local account named `panel` without a password, if there is none. Anyone at the device can sign in to it; to set a password, create the account yourself first.
2. In your own account, open PowerShell **as administrator** in this folder and run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\install-panel.ps1
   ```

3. Turn on automatic sign-in for `panel`. Use [Sysinternals Autologon](https://learn.microsoft.com/sysinternals/downloads/autologon), which stores the password encrypted. If Windows insists on Windows Hello, turn off *For improved security, only allow Windows Hello sign-in* under Settings > Accounts > Sign-in options.
4. Restart. The panel should appear without any input.

The installer also stops the PC from sleeping and the screen from switching off while on mains power. Those are settings for the whole machine.

To update, pull or edit the code and run step 2 again; it restarts the panel if `panel` is signed in. To remove the auto-start, add `-Uninstall`.

To leave the full-screen panel: press Ctrl+Alt+Del and sign out, or use a keyboard shortcut such as Alt+F4 (it reopens after a few seconds). This is not a locked-down kiosk: Windows 11 Home has no Assigned Access.

### Surface tips

- Always plugged in wears the battery. In the Surface UEFI (hold Volume Up while powering on) enable **Battery Limit**, or turn on smart charging in the Surface app.
- Set Windows Update active hours so restarts happen at night.

## Data and secrets

Settings are in `data/config.json` and keys in `data/secrets.json` (demo mode uses `data/demo`) (on the installed panel: `C:\HomeHub\data`). `data/` is gitignored. Logs are `server.log` and `server-error.log` in the same folder on the panel.

The server listens on `127.0.0.1` only.

## License

[MIT](LICENSE). Not affiliated with or endorsed by Signify (Philips Hue) or Yamaha; their names are used only to say what this works with. Weather data by [Open-Meteo](https://open-meteo.com) (CC BY 4.0), free for non-commercial use. Radar by KNMI, imagery by EOX, place names by Kadaster (all CC BY 4.0).
