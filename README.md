# DocStitch

An offline Chrome extension that edits PDFs, opens documents, code and notebooks, and stitches pages from any of them into one PDF.

Everything runs inside the browser. There is no server, no account and no upload.

## Features

### PDF editor
- **Text:** any size from 4 to 400, any colour, bold, italic, underline, and left, centre or right alignment.
- **Fonts:** 23 built-in families with search, plus the fonts installed on the computer.
- **Pictures:** add from a file, by dropping or by pasting, then move and resize.
- **Drawing:** freehand pen, highlighter, lines, arrows, boxes and ellipses. Set the colour, thickness, opacity and fill.
- **Cover up:** hide part of a page behind a solid colour.
- **Changing your additions:** move, resize, restyle, duplicate, delete, erase, and bring to front or send to back.
- **Undo and redo**, zoom, fit to width and jump to a page.
- **Password-protected PDFs** open after you enter the password.
- **Real text:** added text can be selected and searched in the saved PDF, including Bangla. The few exceptions are under Limits.

### Merging
- Combine page ranges from any number of files, in any order, and use the same file as often as you like.
- Build the order with steps you can drag, duplicate and remove, or type it as one line: `A1-3, B2-5, A4-`
- Mix PDFs, Word files, slides, notebooks, code and pictures in one result.
- Add files that are open in other Chrome tabs and windows, including edits you haven't saved yet.
- Preview every page of the result, name the file, then download it or open it in the editor.

### Notebooks
- A layout like Google Colab, with run numbers, coloured code and saved outputs.
- Edit, add, move and delete code and text cells. A deleted cell can be brought back with **Undo**.
- Shows Markdown, formulas, tables, charts and coloured error messages.
- Saves as a normal `.ipynb` file.

### Text and code
- Syntax colours for more than 30 languages, including Python, JavaScript, Java, C++, SQL and HTML.
- Line numbers, code folding, bracket matching, word suggestions, find and replace, and undo.
- Preview for Markdown files.
- Keeps the file's line endings when saving. Text is saved as UTF-8.
- **Mark up as PDF** turns any text, code file or notebook into a PDF you can draw on.

### Word, PowerPoint and pictures
- `.docx` and `.pptx` files open as PDF copies, so you can mark them up and merge them. The original isn't changed.
- Uses the closest matching fonts, and tells you when one is missing.
- Pictures open as a page you can edit like any PDF.

### Dark mode and themes
- Light, dark, or the same as the computer.
- Five colour sets, or your own background, text and button colours.
- White pages turn dark. Other backgrounds are detected, and you are asked what to do with them.
- Saved files always keep their original colours.

### Everywhere
- **Works offline**, with nothing to sign up for.
- **Many tabs:** each document has its own tab and undo history.
- **Automatic backup:** a reload doesn't lose your edits. If you close a tab by accident, reopen it with Ctrl+Shift+T.
- **Drag and drop** in the editors and the merger, with several files at once.

## Supported files

| File | View | Edit | Saves as | Merge |
|---|---|---|---|---|
| PDF | Yes | Add things on top of the page | PDF | Yes |
| Word `.docx`, PowerPoint `.pptx` | As a PDF copy | Add things on top of the copy | PDF | Yes |
| Notebook `.ipynb` | Yes, laid out like Colab | Code and text cells | `.ipynb` | Yes |
| Text, Markdown, CSV and code files | Yes | Fully | Same format | Yes |
| Pictures (PNG, JPEG, WebP, GIF and others) | Yes | Add things on top | PDF | Yes |
| `.doc`, `.ppt`, `.xls`, `.xlsx`, OpenDocument | No | No | | Save as PDF first |

## Install

Needs Chrome 123 or newer.

1. Put the `docstitch` folder somewhere permanent. Chrome runs the extension from there.
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `docstitch` folder.
4. Optional: open the extension's **Details** and switch on **Allow access to file URLs**. This lets it read files that are open in Chrome from your computer.

## Use

### Edit a PDF
Click the DocStitch icon, then **Edit the PDF in this tab**, or **Open the editor** and drop a file on the page. Pick a tool, change the page, then **Download PDF**. The original file is never changed.

### Merge files
1. Open **Merge files** and add files by dropping them or from the list of open tabs. Each file gets a letter.
2. Build the order with steps, or type it: `A1-3, B2-5, A4-`
3. Check the preview, then download the result or open it in the editor.

| Write | To get |
|---|---|
| `1-3` | pages 1 to 3 |
| `5` | one page |
| `4-` | page 4 to the end |
| `5-1` | pages 5 to 1, backwards |
| `odd`, `even`, `last`, `all` | those pages |

### Edit a notebook
Click a code cell to edit it. Double-click a text cell to edit it, and press Shift+Enter when done. Point between two cells to add one there. Formulas, tables, charts and coloured error messages are shown. Code can't be run.

### Dark mode
Press **Theme** at the top of any screen and choose **Same as computer** (the default), **Light** or **Dark**. Pick one of the five colour sets, or set the background, text and button colours yourself. All open DocStitch tabs change together.

- **White pages** get your background and text colours. Coloured text keeps its hue, charts on white change with the page, and photos stay as they are.
- **Any other background** is detected and left alone. When you reach such a page, a strip names the colour it found and asks what to use instead. You can also keep the original, or give the same answer for the whole file. To change your mind, use **Choose again** in the Theme panel.
- To darken only the menus, switch off **Darken document pages too**.

Dark mode changes only what you see. Saved and merged files keep their original colours, and so do the merge previews.

### Word and PowerPoint fonts
The first time, DocStitch asks to use the fonts on your computer. Say yes for the closest match. Otherwise it uses built-in fonts with the same letter widths as Calibri, Cambria, Arial, Times New Roman and Courier New. If a font isn't available, a message names it.

## Editor shortcuts

| Key | Action | Key | Action |
|---|---|---|---|
| V | Select | Ctrl+Z / Ctrl+Y | Undo / redo |
| T | Text | Ctrl+B / I / U | Bold, italic, underline |
| I | Picture | Ctrl+D | Duplicate |
| P | Draw | Delete | Remove the selected item |
| H | Highlight | Arrow keys | Move by 1 point (Shift: 10) |
| L / A | Line / arrow | Ctrl+S | Download the PDF |
| R / O | Box / ellipse | Ctrl+wheel | Zoom |
| C | Cover up | Ctrl+V | Paste a picture |
| E | Eraser | Esc | Finish or deselect |

Hold Shift for straight lines and equal sides. When resizing a picture, Shift lets you change its proportions.

## Limits

- In dark mode, a scan is one big picture, so photos inside a white scanned page change colour too.
- In notebooks, charts with a coloured background keep it, without a question.
- Text already in a PDF can't be rewritten. Cover it up and type over it.
- **Cover up only hides content.** The words underneath stay in the file, so don't use it for secrets.
- Word and PowerPoint files are converted, so complex layouts can differ from Office. Check the result.
- Emoji, right-to-left scripts and a few fonts are saved as sharp pictures. They look right but can't be selected.

## Privacy

- Files stay on your computer. DocStitch contacts a website only when you ask it to open a file from a tab on that site.
- Pictures, scripts and links inside your documents can't load anything from the internet.
- Open documents are backed up inside Chrome so a reload loses nothing. A backup is deleted the next time the editor opens once it is 3 days old.

| Permission | Why |
|---|---|
| `tabs`, `activeTab` | List files open in other tabs and windows |
| `file:///*` | Read files opened from your computer, only if you switch it on |
| `unlimitedStorage` | Back up large documents |
| Websites (optional) | Asked for one site at a time, when you open a file from it |
| Fonts (Chrome asks) | Use the fonts on this computer |

## Project layout

| Path | Contents |
|---|---|
| `popup.*`, `editor.*`, `text.*`, `merge.*` | The four screens |
| `lib/` | Shared code: opening, fonts, text, conversion, saving |
| `vendor/` | Libraries, bundled so nothing is downloaded |
| `fonts/` | 23 open-licence font families |

There is no build step for the extension's own code. Edit a file, then press the reload button on `chrome://extensions`.

## Licences

The libraries and fonts have their own open-source licences. See `vendor/NOTICE.txt` and the licence files in `fonts/`.
