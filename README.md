# Claim Chart Builder

Free tool that builds patent claim charts from PDFs and saves them as Word files. It runs in your browser, with no AI, no account and no upload.

**[Open the app](https://prajapatiabhishek.github.io/patent-claim-chart-offline/)** | **[Claude AI version](https://claude.ai/artifact/7kbsVFKMbdQ6XZiKKHkLS3)** (needs a Claude account)

## What it does
- Reads one or more patent PDFs and splits the chosen claims into lines.
- Matches each line to passages copied word for word from the Detailed Description. Background, Summary and Abstract are not used.
- Understands word families (insert, inserting) and common patent synonyms (hold, retain, secure).
- Reads reference numerals, such as "cone 20", with their figures and paragraphs.
- Flags claim words that never appear in the description.
- Cuts long claim lines into parts and shows which parts are supported, partly supported or missing.
- Suggests more passages that you can add with one click. Every cell can be edited.

## Ways to add a patent
- **PDF:** drop the file.
- **Paste:** open the patent on Google Patents, press Ctrl+A and Ctrl+C, and paste. This is the most accurate way.
- **Scan:** PDFs without selectable text can be read in the browser. This is slow and can misread letters, so compare the result with the PDF.

## How matching works
Each important word in a claim line is compared with every sentence, and with pairs of neighbouring sentences. Rare words count more, synonyms count a little less than exact words, and passages that name the right part numbers rank higher. The percentage shown is the share of the line's important words found in the passage.

Add your own synonyms under Matching settings, or in `thesaurus.js` for everyone.

**Matching by meaning** is optional. A small language model (all-MiniLM-L6-v2) runs in the browser and scores the sentences, so different wording can match. It downloads about 35 MB once. The text shown is still copied from the patent.

## Limits
- Small numbers inside equations can be lost when a PDF is read.
- A match does not prove support. Read every passage before relying on it.
- A patent number alone cannot fetch the PDF. The app links to Google Patents, where you can copy the text or download the PDF.

## Run it yourself
Run `python3 -m http.server` in this folder and open http://localhost:8000. Opening `index.html` directly also works, except for scans and matching by meaning.

Run `sh version.sh` before each commit, so browsers load the new scripts.

## Credits
Built by [Abhishek Prajapati, IP Professional](https://www.linkedin.com/in/medtechabhishek). MIT License. Uses pdf.js (Apache-2.0), docx (MIT), JSZip (MIT), transformers.js, tesseract.js and all-MiniLM-L6-v2 (Apache-2.0), and Tesseract English data (Apache-2.0).
