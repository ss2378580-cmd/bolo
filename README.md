# Bolo: speak it, and the form fills itself

**बोलो, फ़ॉर्म भर जाएगा.** Bolo fills any fillable PDF form from what you *say*, in Hindi, Hinglish or English. It checks every ID number with exact rules and official records before it touches the form.

Built for *Make Saturdays Great Again* (Road to YC, Masters' Union), track **Rethink the Everyday**.

## The problem
Every day, millions of Indians fill forms: scholarships, bank KYC, college admission, jobs, government schemes. The forms are in English, they're long, and one wrong digit means rejection. So people queue at a cyber café and pay ₹50–200 for someone to type it for them. They hand over their Aadhaar, bank details and phone number to a stranger, and they still can't check what was typed.

**Why it happens:** forms are designed for people who are comfortable reading English, but many of the people who need these schemes most aren't.

**Why AI agents haven't fixed it:** two new bottlenecks.
- **Trust.** An AI that is right 95% of the time is useless when one wrong Aadhaar digit gets the form rejected. Nobody should paste their Aadhaar and bank account into a cloud chatbot either.
- **Cost.** Cloud AI per form, at India scale, isn't free.

## What Bolo does
1. Open a form (a built-in sample, or upload any fillable PDF; Bolo reads its fields).
2. Tap the mic and just talk: "Mera naam Priya Sharma hai, janam 5 March 2005, ghar ki aamdani dhai lakh…". Say it in any order, in any language mix.
3. An AI running **on your own computer** (Ollama) turns that into field values in about 1 second. It writes names in English, dates as DD/MM/YYYY, and turns "dhai lakh" into 250000.
4. **Exact checks, not guesses:**
   - **Aadhaar:** the Verhoeff checksum, the real check digit every Aadhaar number carries, catches a misheard digit. Bolo then asks you to repeat it, out loud, in Hindi.
   - **PIN code:** looked up in India Post records; district and state fill themselves.
   - **IFSC:** looked up in the IFSC registry; bank and branch fill themselves.
   - **Mobile, dates, email, account numbers:** format rules, so impossible dates and short numbers are flagged.
5. Bolo asks for whatever is still missing, one question at a time, by voice.
6. Download the filled PDF, ready to print or upload.

Every step shows up in a "What Bolo did" log, so you can see exactly what was checked and where each value came from.

## How it's built
- Vite + React + TypeScript, `pdf-lib` to read and fill AcroForm fields in the browser.
- Voice input: the browser's built-in speech recognition (`hi-IN` / `en-IN`); spoken prompts use speech synthesis.
- AI: Ollama (`qwen3:8b`) on the same machine, with a JSON schema for structured output. The hosted version can use Groq through a small server function (`api/extract.ts`), and the key stays on the server.
- Checks: `src/lib/validate.ts` (Verhoeff, PIN, IFSC, mobile, date). Unit tests: `npm test`.

## Run it
```bash
npm install
ollama pull qwen3:8b   # any chat model works
npm run dev            # open http://localhost:5173 in Chrome or Edge
```
For the hosted version, set `GROQ_API_KEY` in the Vercel project.

## Honest limits
- Works with *fillable* PDFs. Scanned paper forms are next, using a vision model to find the boxes.
- Voice-to-text uses the browser's speech service; the form data itself is understood by the local model.
- The sample form and the demo identity (Priya Sharma) are made up for demonstration.
