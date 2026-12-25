# Set up Plekt Companion

> Companion is not made or approved by Netflix or Amazon. It reads your own watch history from their websites
> automatically. Their terms do not allow automated tools, so they could block or restrict your account. It reads slowly
> to reduce load, but this does not remove the risk. Turn it on only if you accept that.

You need:

- A Plekt version with a **Plekt Companion** card under Settings, Connections.
- Chrome 123 or later, another Chromium browser such as Edge or Brave, or Firefox 142 or later, on a computer.
- To be signed in to Netflix or Prime Video in that browser.

## 1. Install

Download the file for your browser from the
[latest release](https://github.com/Lasikiewicz/plekt-companion/releases/latest).

### Firefox

1. Download the file that ends in `.xpi`.
2. Open `about:addons`, click the gear and choose **Install Add-on From File**. Pick the file.
3. Firefox lists the data Companion sends. It counts your own Plekt server as outside the browser. The technical data is
   optional: see the [privacy policy](../PRIVACY.md). Firefox offers it again with each address you allow.
   Firefox's own words say it is shared "with extension developer". That is not so here: it goes to your own Plekt only.

To update, do the same with the newer file. Your settings stay.

### Chrome, Edge or Brave

Companion is not in the Chrome Web Store, so the browser loads it from a folder on your computer.

1. Download the file whose name contains `chrome`, and unpack it. You get a folder named `plekt-companion-chrome`.
2. Move that folder to a place where it can stay. The browser reads it every time it starts.
3. Open `chrome://extensions` and turn on **Developer mode**.
   Leave it on: Chrome can turn Companion off without it.
4. Click **Load unpacked** and pick the `plekt-companion-chrome` folder, the one with `manifest.json` in it.

To update, replace the contents of that same folder with the newer ones, then click the reload arrow on Companion's card
in `chrome://extensions`. **Do not skip the reload:** without it Chrome can keep running the old version, even after a
restart. Your settings stay as long as the folder has the same name and place.

Neither version updates itself. If your Plekt needs a newer Companion, Companion says so and stops until you update it.

## 2. Connect to Plekt

1. In Plekt, open Settings, Connections, **Plekt Companion**, give this browser a name and add it. Plekt shows an address
   and a token. The token is shown once.
2. Click the Companion icon in the browser, then **Settings**. Paste the address and the token and click **Connect**.
3. The browser asks whether Companion may reach that address. Allow it.

Use a separate token for each browser. You can revoke one in Plekt at any time. A plain `http://` address works only on
your own network, and Companion warns you that it is not encrypted.

## 3. Turn on a service

1. Open Netflix or Prime Video in the same browser and open the profile you want.
2. In Companion's settings, turn the service on. For Prime Video, pick the address you use.
3. Read the note, and accept it if you agree. Nothing is read from the service before that.
4. The browser asks for access to the service. **On an Amazon address this covers the whole site, shop included**, because
   browsers cannot allow only a part of a site. Companion opens only the Prime Video history, its later pages and
   progress. If `primevideo.com` works for you, choose that one.
5. Companion shows which profile is open. Click **Sync this profile**. Only that profile is ever sent.

## 4. The first import

Choose **Import existing history** to add what the profile has already watched, or **Start from now** to leave it out.

- **It is slow on purpose.** After a short start Companion makes one request every 5 seconds, because Netflix has blocked
  an account's website for hours after faster reading. A test history of about 6,000 Netflix entries took two and a half
  hours. A Prime Video history of about 570 entries took 7 minutes.
- You can keep using the browser. Closing it or the computer only pauses the import.
- Leave the chosen profile open in that browser. If another one is open, Companion waits and says so.
- Import in one browser at a time.
- Imported watches are not sent to Trakt or Simkl. Plekt may later mark titles you own as watched on your media servers.
- Both services list only the latest watch of each title, so earlier watches of the same title are not in the import.

## 5. The review page

Plekt adds what it is sure about and asks you about the rest. Companion shows how many titles wait, with a link to the
**Companion review** page in Plekt. That page also shows how far an import is.

**Expect a long list after a long history.** Services forget how much you watched of titles they no longer offer. In the
test history that was about 4 in 10 entries. Plekt settles some of them itself, asks one question for the rest of that
group, and leaves titles it could not match for you to match or dismiss. Nothing that waits counts as watched.

## After that

Companion checks for new watches every 3 hours while the browser is open, or when you click **Sync now**. This includes
what you watched on a TV or phone. You can change how often in its settings.

Something you just watched can take a while to appear: about half an hour on Prime Video, and up to 6 hours on Netflix
when it has not saved your place yet.

## If something stops

Companion's icon shows **!** when it needs you, and its settings say why.

| Message | What to do |
| --- | --- |
| Does not read until you accept the note | Open Companion's settings, read the note and accept it. After an update this can be asked once for a service you already use |
| Open on another profile | Open the profile you chose, then **Sync now**. Nothing was sent from the other one |
| Wants you to sign in | Open your watch history on the service's website, sign in, then **Sync now** |
| Is not answering, or asked to slow down | Wait. The service may be limiting your browser. Companion tries again by itself, later each time |
| Changed how its website works | Look for a newer Companion |
| This Plekt needs a newer version of Companion | Update as described above |

For anything else, open **Details and help** in Companion's settings, click **Copy details** and add the text to an
[issue](https://github.com/Lasikiewicz/plekt-companion/issues). It holds no token, address, title or profile name.

## Stop using it

Turn a service off to stop reading it. **Disconnect** erases everything Companion keeps in the browser. Then remove the
extension, and revoke the browser in Plekt.
