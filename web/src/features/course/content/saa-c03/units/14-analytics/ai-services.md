AWS offers ready-made AI services: you call an API with text, images, audio or documents, and get results back, with no model to train or host. The exam expects you to match each one to its job.

## The services in one table

| Service | Input | What it gives back | Typical question |
|---|---|---|---|
| **Comprehend** | Text | Language, entities, key phrases, **sentiment**, PII, custom classes | "Find the sentiment of customer reviews" |
| **Translate** | Text, documents | The text in another language | "Show support articles in 20 languages" |
| **Transcribe** | Audio, video | Text of the speech | "Turn call recordings into searchable text" |
| **Polly** | Text | Lifelike speech | "Read articles aloud in the app" |
| **Lex** | Voice or text from a user | A conversation: intents and answers | "Build a chatbot that books appointments" |
| **Rekognition** | Images, stored video | Labels, faces, text, unsafe content | "Detect inappropriate images that users upload" |
| **Textract** | Scanned documents, PDFs | Text **plus** forms, tables and fields | "Pull fields from scanned invoices and tax forms" |

## Language

- **Comprehend** analyses text: the language, people, places and organizations (entities), key phrases, overall and targeted **sentiment**, and **PII** that can be redacted. Custom classification and custom entity recognition learn your own categories from examples. **Comprehend Medical** extracts medical information. Comprehend's topic modeling, event detection and prompt safety classification **stopped accepting new customers on April 30, 2026**; AWS suggests Amazon Bedrock for those jobs. The other features aren't affected.
- **Translate** is neural machine translation, in real time or in batches of documents from S3. **Custom terminology** keeps brand and product names right; it can detect the source language by itself.

## Speech

- **Transcribe** turns speech into text, from files or live streams. It can tell speakers apart, use a **custom vocabulary** for product names and jargon, and **redact PII** from transcripts. **Call Analytics** adds sentiment and call summaries for contact centres.
- **Polly** turns text into speech in many voices and languages (standard, neural and generative voices). **SSML** tags control pronunciation, pauses and emphasis, and **lexicons** fix how particular words are said.
- **Lex** builds chatbots and voice bots with the same speech and language technology as Alexa. You define **intents** (what the user wants), sample **utterances**, and **slots** (the details to collect). A Lambda function can fulfil the request. Lex integrates with Amazon Connect for contact centres.

**Trap:** Transcribe is speech **to** text; Polly is text **to** speech. Lex is the conversation itself; behind the scenes it understands speech, but the answer to "build a chatbot" is Lex, not Transcribe plus Comprehend.

## Images, video and documents

- **Rekognition** analyses images and stored videos: objects and scenes (labels), faces (detection, comparison, search in a collection of known faces), celebrities, text in images, **content moderation**, and protective equipment. **Custom Labels** trains it on your own objects. Stored-video analysis runs asynchronously and reports through SNS when it's done. Two changes: the people-pathing feature ended on October 31, 2025, and the streaming video and bulk image analysis features stopped accepting new customers on April 30, 2026. Older material sends live camera streams from Kinesis Video Streams straight into Rekognition; for a new account, frames are sent to the image API instead.
- **Textract** reads documents. Plain OCR gives the words; Textract also keeps the structure: **forms** (key-value pairs), **tables**, signatures, and answers to **queries** such as "What is the policy number?". Specialized APIs handle invoices and receipts, and identity documents. Multi-page PDFs in S3 are processed asynchronously. **Amazon Augmented AI (A2I)** sends low-confidence results to people for review.

**Trap:** "Extract the values of fields and tables from scanned forms" is Textract. Rekognition can find text in a photo, but it doesn't understand form fields or tables.

**Trap:** "Moderate images uploaded by users" is Rekognition content moderation. Comprehend works on text only.

## Putting them together

AI services combine well, often joined by S3 events and Lambda or Step Functions:

- A call recording lands in S3 → **Transcribe** → **Comprehend** for sentiment → results queried with Athena.
- A product description → **Translate** into several languages → **Polly** to create audio versions.
- A scanned claim form → **Textract** → fields stored in DynamoDB, with A2I review when confidence is low.

When none of the ready-made services fits, train your own model with SageMaker AI (next lesson).
