
# Friday – Personal AI Assistant

Friday is an AI-powered personal assistant web application designed to provide an interactive AI chat experience. It supports intelligent conversations, image generation, chat history, voice interaction, and other productivity features through a modern web interface.

## Features

### AI Chat
- Interactive AI-powered conversations.
- Real-time responses from the backend.
- Markdown-formatted responses.
- Code syntax highlighting.
- Conversation history and chat management.

### Image Generation
- Generate images from text prompts.
- Display generated images directly in chat.
- Download generated images.
- Regenerate images using the original prompt.

### Chat Management
- Create new conversations.
- Save and access previous conversations.
- Search chat history.
- Rename conversations.
- Delete conversations.
- Export conversations.

### Voice Interaction
- Voice input using browser speech recognition where supported.
- AI response playback using speech synthesis.

### Memory Management
- Store personal information for future conversations.
- View saved memories.
- Add and delete memories.

### User Interface
- Modern chat interface.
- Responsive layout.
- Sidebar navigation.
- Markdown and code formatting.

## Technology Stack

### Frontend
- React
- TypeScript
- Vite
- CSS
- React Markdown
- Remark GFM
- React Syntax Highlighter

### Backend
- Python
- FastAPI
- Pydantic
- Google Gemini API
- SQLite

### Image Generation
- Cloudflare Workers AI
- FLUX.1 schnell

## Project Structure

```text
Friday/
│
├── ai-web-platform/
│   ├── public/
│   ├── src/
│   │   ├── App.tsx
│   │   ├── App.css
│   │   └── main.tsx
│   ├── package.json
│   └── vite.config.ts
│
├── backend/
│   ├── main.py
│   ├── .env
│   ├── friday.db
│   └── venv/
│
└── README.md
```

## Requirements

Install the following before running the project:

- Python 3.10 or later
- Node.js and npm
- Visual Studio Code (recommended)
- Google Gemini API key
- Cloudflare account and Workers AI API token

## Installation and Setup

### 1. Clone the Repository

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
```

Navigate into the project:

```bash
cd Friday
```

### 2. Backend Setup

Navigate to the backend directory:

```bash
cd backend
```

Create a virtual environment:

```bash
python -m venv venv
```

Activate the virtual environment on Windows:

```powershell
.\venv\Scripts\Activate.ps1
```

Install the required Python packages:

```bash
pip install fastapi uvicorn python-dotenv google-genai
```

If your project has a `requirements.txt`, use:

```bash
pip install -r requirements.txt
```

### 3. Configure Environment Variables

Create a `.env` file inside the backend directory.

Add your API credentials:

```env
GEMINI_API_KEY=your_gemini_api_key

CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_API_TOKEN=your_cloudflare_api_token
```

Replace the placeholder values with your own credentials.

**Important:** Never upload your `.env` file or expose API keys on GitHub.

### 4. Start the Backend

From the backend directory, run:

```bash
uvicorn main:app --reload
```

The backend will run at:

```text
http://127.0.0.1:8000
```

FastAPI documentation:

```text
http://127.0.0.1:8000/docs
```

### 5. Frontend Setup

Open another terminal and navigate to the frontend directory:

```bash
cd ai-web-platform
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

The frontend will be available at:

```text
http://localhost:5173
```

## Running the Project

Both frontend and backend must be running simultaneously.

| Component | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend | http://127.0.0.1:8000 |
| API Documentation | http://127.0.0.1:8000/docs |

## Image Generation Workflow

1. Enter an image-generation prompt in the chat.
2. The frontend sends the request to the FastAPI backend.
3. The backend identifies the image-generation request.
4. Cloudflare Workers AI processes the prompt using FLUX.1 schnell.
5. The generated image is returned to the frontend.
6. The image is displayed inside the conversation.
7. Users can download or regenerate the image.

## Security

- API keys are stored in backend environment variables.
- Sensitive credentials should never be committed to GitHub.
- `.env` and virtual environment folders should be excluded from version control.
- Production deployments should use HTTPS and appropriate authentication and rate limiting.

## Future Improvements

- User authentication and account management.
- Improved long-term conversational memory.
- Streaming AI responses.
- Advanced image-generation controls.
- Multiple AI model support.
- File upload and document analysis.
- Cloud database integration.
- Mobile-friendly improvements.
- Production deployment.

## Contributing

Contributions, suggestions, and improvements are welcome.

1. Fork the repository.
2. Create a new feature branch.
3. Make your changes.
4. Submit a pull request.

## Disclaimer

Friday is an independently developed personal AI assistant project. AI-generated responses and images may contain inaccuracies. Users should verify important information.

---

**Friday – Your Personal AI Assistant.**
