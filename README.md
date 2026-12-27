# Offline Patent Claim Chart Builder

Built by **Abhishek Prajapati, IP Professional** | [LinkedIn](https://www.linkedin.com/in/medtechabhishek)

## Try it
- **Free web app (no AI, no account):** https://prajapatiabhishek.github.io/patent-claim-chart-offline/
- **Claude version (AI-assisted, uses your own Claude account):** https://claude.ai/artifact/7kbsVFKMbdQ6XZiKKHkLS3
  Needs a Claude account. The matching uses the visitor's own Claude usage.

Builds a line-by-line claim chart from patent PDFs and downloads it as a Word file.
Runs entirely in your browser. No AI, no account, no server, no internet needed.

## How it works
1. PDF text is read in the browser (pdf.js).
2. The claims are split into lines, and the Detailed Description is cut out
   (Background, Field, Abstract and Summary are not used).
3. Each claim line is matched to description sentences by keyword scoring
   (stop-word removal, stemming, BM25, phrase bonus).
4. Only whole sentences copied from the patent are shown. No words are written by the tool.
5. The chart is edited on screen and exported to .docx (Times New Roman, A4 landscape).

## How to use
1. Add one or more patent PDFs (selectable text, not scans).
2. Choose Independent, Dependent, All, or specific claim numbers.
3. Pick a method and press **Build**. Each claim line is matched to sentences from the Detailed Description only.
4. Check and edit the cells, then download the Word file.

**Minimum match (%)**: how many of the important words in a claim line a description sentence must contain to be shown.
Higher (70 to 100) gives fewer, stricter passages and more empty cells. Lower (30 to 50) gives more passages, some loosely related. Start at 50.

**Passages per claim line**: the most sentences shown for each line, best match first.

**Grey label under a passage** (screen only): "matched 75% of claim words" means 75% of the line's important words appear in that sentence. Always read the passage yourself.

## Four ways to find passages (pick in the app)
1. **Offline keyword matching** (default): free, no internet.
2. **Semantic matching**: a small free embedding model (transformers.js, about 25 MB) runs in the browser.
   Downloads once from the internet, then the browser keeps it. Not covered by automated tests here.
3. **Copy and paste**: the app writes a prompt, you paste it into any chatbot you are already signed in to,
   paste the reply back. No API key.
4. **Your own API key or local AI**: Gemini, Groq, OpenRouter, OpenAI, or Ollama on your computer.
   The key stays in your browser.

In every mode, only text found word for word in the patent description is kept.

## Run it
- **GitHub Pages:** push this folder, then Settings > Pages > Deploy from branch.
- **Locally:** `python3 -m http.server` in this folder, then open http://localhost:8000
  (opening index.html directly also works in most browsers).

## Limits
- Keyword matching does not understand synonyms. Lower "Minimum match" to see more
  candidates, raise "Passages per line", and edit any cell by hand.
- PDFs need selectable text. Scanned PDFs are not supported.
- Bibliographic fields are read from the printed INID codes ((54), (73), ...);
  anything not found is left blank.

## Third-party libraries (in /vendor)
pdf.js (Apache-2.0), docx (MIT), JSZip (MIT).

License: MIT (this project's own code).

## Contact
Abhishek Prajapati, IP Professional | https://www.linkedin.com/in/medtechabhishek
