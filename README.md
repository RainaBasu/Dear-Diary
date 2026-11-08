# A Soft Place to Land

A private, local digital diary:

- Tulip painting background and a blush, mauve, butter-yellow and sage palette
- Title every entry, write as much as you like, and hit **Save** (or `Ctrl/⌘ + S`)
- **Search** across titles and text
- **Add photos** from your files (up to 12 per entry; large photos are shrunk automatically)
- Saved to a **SQL database (SQLite)**: one file, `data/diary.db`, inside this folder. No database server to install.

## 1. Run it in VS Code

1. Unzip the download and open the `soft-place` folder in VS Code (**File → Open Folder**).
2. Install **Node.js** (LTS) from https://nodejs.org if you don't have it yet.
3. Open the terminal in VS Code (**Terminal → New Terminal**) and run:

   ```bash
   npm install
   npm start
   ```

4. Open **http://localhost:3000** in your browser.

Press `Ctrl+C` in the terminal to stop the diary.

## 2. Start it with one click

- **Windows:** double-click `start-diary.bat`
- **macOS / Linux:** run `./start-diary.sh` (first time only: `chmod +x start-diary.sh`)

Both install the packages the first time, then open the diary in your browser.

### Make a desktop shortcut

- **Windows:** right-click `start-diary.bat` → *Send to* → *Desktop (create shortcut)*. Rename it to "My Diary".
- **macOS:** open **Automator** → *New* → *Application* → add a *Run Shell Script* action containing
  `"/full/path/to/soft-place/start-diary.sh"` → save as "A Soft Place to Land" to your Desktop or Dock.

## 3. Your data

All entries and photos are saved in **`data/diary.db`**. To back up your diary, copy that file somewhere safe. To start fresh, stop the diary and delete that file.

## 4. Settings

The launcher creates a `.env` file from `.env.example`. You can edit it:

| Setting   | Meaning                                              |
|-----------|------------------------------------------------------|
| `PORT`    | Port for the diary. Default `3000`                   |
| `DB_FILE` | Where the database file lives. Default `data/diary.db` |

## Project layout

```
server.js            Express API + SQLite database
public/index.html    Page layout
public/styles.css    Palette and styling
public/app.js        Entries, search, photos, save/delete
public/tulip-bg.jpeg   Tulip painting background
public/art/           Watercolour illustrations for Little Rooms
start-diary.bat      Windows launcher
start-diary.sh       macOS / Linux launcher
```

## API (for reference)

| Method | Route                  | What it does                                            |
|--------|------------------------|---------------------------------------------------------|
| GET    | `/api/entries?q=`      | List entries, newest first; `q` searches title and body |
| GET    | `/api/entries/:id`     | One entry, including photos                             |
| POST   | `/api/entries`         | Create an entry                                         |
| PUT    | `/api/entries/:id`     | Update an entry                                         |
| DELETE | `/api/entries/:id`     | Delete an entry                                         |
| GET    | `/api/health`          | Server and database status                              |

## Feature pages

Under the top bar you'll find five more pages:

- **Garden of Days**: each day you write blooms as a flower on a monthly calendar.
- **Memory Jar**: pull out a random entry from before today.
- **Weather Within**: pick today's weather in The Daybook. The calendar shows each day's weather and a count per type.
- **Passport of Elsewheres**: add a place to an entry and it earns a stamp. Click a stamp to see its memories.
- **Letters to Future Me**: seal a letter with an unlock date. Its text stays hidden until that day.

Your existing entries keep working. The database adds the new columns and table the first time you start the new version.

## Smaller touches

- **Favorite**: tap ♡ Favorite on an entry. Favorites show a ♥ in the list.
- **Stickers**: tap a sticker to add it to an entry. Tap a sticker on the page to remove it.
- **A Penny for Your Thoughts?**: a writing prompt. Click the prompt to add it to Inner Monologues.
- **On This Day**: in the Memory Jar, entries from this date in past years.
- **Page turn**: entries fade and turn when you open them.
- **Passport photos**: each stamp's memories show a thumbnail of their first photo.
