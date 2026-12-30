# Warm-Ups

Adaptive class warm-ups. First module: Spanish sentence builder — students read (and hear) a Spanish sentence and rebuild it in English from word tiles. Difficulty moves 1–5 as they go.

- **Students:** open the site → pick their class → type their 4-digit PIN. They can only start once the teacher opens the warm-up.
- **Teachers:** `…/#/teacher` → sign in → set up classes, units and warm-ups; open/close them; watch live; see results.

## One-time setup (about 10 minutes)

1. **Supabase project.** supabase.com → New project (a new one, separate from JARVIS).
2. **Database.** SQL Editor → New query → paste all of `schema.sql` → Run. Then do the same with `update-0.2.sql`, `update-0.3.sql`, `update-0.4.sql`, `update-0.5.sql`, `update-0.7.sql`, and `update-0.8.sql`, in that order.
3. **Teacher logins.** Authentication → Users → Add user → Create new user, once per teacher.
   - Email: `lastname@warmup.local` (or a real email). They sign in with just `lastname`.
   - Password: anything. Tick **Auto Confirm User**.
   - On first sign-in each teacher sets the name students see (e.g. "Sra. López").
   - Classes, rosters and results belong to one teacher. **Units are shared**: every teacher can use and edit them; only the teacher who made a unit can delete it, and not once it's been used in a warm-up.
4. **Turn off public sign-ups.** Authentication → Sign In / Providers → turn off "Allow new users to sign up".
5. **Connect the site.** Project Settings → API. Copy the Project URL and the anon / publishable key into `config.js`.
6. **Publish.** GitHub repo → Settings → Pages → Deploy from branch → `main` / root.

## How it's organized

The teacher page has three tabs:

- **Run** — pick a class, a game, and a deck → **Open now** (or save for later). Open and recent warm-ups are listed underneath.
- **Library** — all decks, grouped by folder (course or unit), with search and type filters. Every teacher can use and edit every deck; only the teacher who made a deck can delete it, and not once it's been used.
- **Classes** — rosters, PINs (printable cards), and the results archive for each class.

## Decks

A deck is a spreadsheet: one row per item. The deck **type** sets the columns, and each game plays one type, so a deck can feed every game of that type.

| Type | Required columns | Optional columns | Games |
|---|---|---|---|
| 📖 Vocabulary | `term, definition` | `category, subcategory, wrong_def1–3, sentence, image` | Zero In, Word Reveal, Outrun the Sandworm · soon: Flashcards, Matching |
| 🗣️ Sentence pairs | `level, sentence, translation` | `also_accept, decoys, word_tips, notes` | Sentence Builder · soon: Reverse builder, Listen and type |
| ☑️ Multiple choice | `question, correct, wrong1` | `wrong2–3, image, explanation, level` | Outrun the Sandworm · soon: Adaptive quiz |
| 💡 Prompt and reveal | `prompt, reveal` | `media, constraint` | soon: How would you make it?, Quick write |
| 🗂️ Sort into groups | `item, group` | | soon: Bucket sort |
| 🔢 Put in order | `title, step1, step2` | `step3–8` | soon: Sequence it |
| 🖼️ Image set | `image, techniques` | `explanation, credit` | Which One? · soon: Spot it |

**Making a deck:** Library → **+ New deck** → pick a type → **Download template** (or **Copy AI prompt**, paste it into ChatGPT/Claude/Gemini with your topic) → paste the filled sheet or upload the CSV → **Check sheet** → **Save deck**. You can also start empty and add items one at a time.

**Editing:** the deck page is a spreadsheet-style table: click any cell and type, Enter moves down a row, **+ Add row** adds one, ✕ deletes (with undo), ⤢ opens a row in a form. Edits are held until you click **Save changes** (rows with a problem turn red and block the save). Use **− / +** to zoom, **Wrap text** to show long cells in full or on one line, and **Full width** to use the whole screen — these are remembered. The pasted-sheet preview shows every row, and you can fix problem rows in place before saving. For big rewrites you can still **Download CSV** → edit in Google Sheets → **Update from sheet** (replace all, or add to the end). **Copy AI prompt** on a deck includes the whole deck and asks the AI to fill only the blank cells.

Lists use `|` inside one cell (`also_accept`, `decoys`, `word_tips`). Two right categories use ` / ` (`Photo / Video`).

## Games

### Sentence Builder (Sentence pairs decks)
Students read and hear a sentence and rebuild the translation from word tiles. Self-paced; difficulty moves 1–5 (two right → up, two wrong → down). A student finishes at the goal, at their time limit, or when you close it. Decoy tiles show at levels 4–5.

### Zero In (Vocabulary decks)
You run it from the board; students answer on their devices.
1. Pick a word by **Vote** (3 random words) or **Wheel**. A tied vote goes to the wheel.
2. **Category** round → **Subcategory** round → **Definition** round. Students lock in one answer; counts stay hidden until you tap **Reveal**.
3. Final card: term, definition, sentence, image.

Wrong answers are built from the deck: category options come from the deck's other categories, subcategory options prefer the same category, and definition options use `wrong_def1–3` if filled, otherwise other terms' definitions. A deck without categories or subcategories just plays fewer rounds.

### Word Reveal (Vocabulary decks)
Reverse Zero In, self-paced. Each student gets the deck in shuffled order. Clues unlock one at a time — **category → subcategory → definition** — on each guess or when the clue's timer runs out (default 20 seconds), whichever comes first. Each clue gets a fresh timer. After the definition they get one more timer window, then the term is revealed and they move on. (Untick "New clue after each guess" on the Run page for timer-only clues.)
- **Guessing:** the first two guesses can be any word and show which letters are in the term (yellow). From guess 3, the Wordle board appears with the term's letter count: green = right spot, yellow = wrong spot, gray = not in it.
- **Points:** solving during clue 1 of 3 = 3 points, clue 2 = 2, definition = 1, time up = 0.
- **One-word game:** everyone gets the same word (pick one or random); students who solve it wait for the class.
- **Options:** seconds per clue, optional time limit. All checking happens on the server, so the term never reaches the device until it's solved or missed.

### Outrun the Sandworm (Multiple choice or Vocabulary decks)
Whole class, on the board, no student devices. A futuristic helicopter flees a sandworm across the desert.
- Call on the student shown (shuffled from the class roster; **Skip** or **Absent** as you go), then click the answer they gave or **Correct / Incorrect**.
- **Right:** +1 distance toward the safe zone and +1 lead on the worm. **Wrong:** the worm lunges and the lead drops. Lead hits 0 = caught; reach the goal = escaped.
- **3 in a row** earns an upgrade the class picks: Deflector Shield (blocks the next miss), Afterburner (+2 distance), Sonic Decoy (+2 lead). They wait in the tray until you use them.
- Keys: 1–4 answer · C / X correct / incorrect · N or Space next · S skip · U undo. Full screen button for the projector. Nothing is saved to results.
- Vocabulary decks become "What does ___ mean?" with the definition and near-miss definitions.

### Which One? (Image set decks)
Self-paced. Each round names a technique and shows 4 images; exactly one is tagged with it. Students tap that one, then see the right answer and its explanation.
- **Images** live in this repo's `images/` folder (or use full https links). The deck's `image` column holds the file name. The deck page shows a thumbnail gallery so you can spot missing files.
- **Tag everything** an image clearly shows, separated by `|`, spelled the same across the deck. A technique is only asked if at least 3 images *don't* have it.
- **Options:** optional goal (correct answers) and time limit.

### Score
- **Accuracy** = correct ÷ answered · **Goal** = correct ÷ goal (Sentence Builder) · **Points** = sum of the levels of right answers
- **Classes → Results** shows every warm-up for a class (students × days). "Copy for spreadsheet" copies the grid.

## Files
- `index.html` — the app (student + teacher)
- `logic.js` — grading, difficulty, question picking, sheet import
- `config.js` — Supabase connection
- `schema.sql` — database tables, security rules, student functions
- `update-0.2.sql` — teacher profiles, shared units, class results archive
- `update-0.3.sql` — Zero In
- `update-0.4.sql` — deck library, folders, game per warm-up
- `update-0.5.sql` — Word Reveal
- `update-0.7.sql` — Word Reveal: a guess unlocks the next clue
- `update-0.8.sql` — Image set decks + Which One?
- `whichone.js` — Which One? student screen
- `outrun.js` — Outrun the Sandworm (teacher screen + canvas scene)
- `images/` — image files for Image set decks (original Pexels file names kept for credit)
- `image-sample.csv` — Image set sample (5 Pexels photos, credited)
- `wordreveal.js` — Word Reveal student screen
- `decks.js` — deck types, templates, import/export, AI prompts
- `library.js` — Library pages
- `grid.js` — spreadsheet-style deck editor
- `zeroin.js` — Zero In teacher and student screens
- `vocab-sample.csv` — Comm Tech vocabulary sample
- `sample-unit.csv` — Spanish sentence pairs sample
