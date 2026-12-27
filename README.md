# Claim Chart Builder

Free tool that builds patent claim charts from PDFs and saves them as Word files. It runs in your browser, with no AI, no account and no upload.

**[Open the app](https://prajapatiabhishek.github.io/patent-claim-chart-offline/)** | **[Claude AI version](https://claude.ai/artifact/7kbsVFKMbdQ6XZiKKHkLS3)** (needs a Claude account)

## What it does
- Reads one or more patent PDFs and splits the chosen claims into lines.
- Matches each line to passages copied word for word from the Detailed Description. Background, Summary and Abstract are not used.
- Understands word families (insert, inserting) and common patent synonyms (hold, retain, secure).
- Reads reference numerals, such as "cone 20", with their figures and paragraphs.
- Flags claim words that never appear in the description.
- Suggests more passages that you can add with one click. Every cell can be edited.

## How matching works
Each important word in a claim line is compared with every sentence, and with pairs of neighbouring sentences. Rare words count more, synonyms count a little less than exact words, and passages that name the right part numbers rank higher. The percentage shown is the share of the line's important words found in the passage.

Add your own synonyms in `thesaurus.js`, one group per line.

## Limits
- PDFs need selectable text. Scanned PDFs are not supported.
- The tool compares words, not meaning. Read every passage before relying on it.
- A patent number alone cannot fetch the PDF. The app links to Google Patents, where you can download it.

## Run it yourself
Open `index.html`, or run `python3 -m http.server` in this folder.

## Credits
Built by [Abhishek Prajapati, IP Professional](https://www.linkedin.com/in/medtechabhishek). MIT License. Uses pdf.js (Apache-2.0), docx (MIT) and JSZip (MIT).
