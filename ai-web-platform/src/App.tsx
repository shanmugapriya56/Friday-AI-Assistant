import { useEffect, useRef, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import "./App.css";

type Message = {
  role: "user" | "assistant";
  content: string;
  image?: string;
  mime_type?: string;
  image_prompt?: string;
};

type Chat = {
  id: string;
  title: string;
  messages: Message[];
  updatedAt: number;
};

type Memory = {
  id: number;
  category: string;
  content: string;
  created_at: string;
  updated_at: string;
};

type MemoryResponse = {
  old_memories: Record<string, string>;
  advanced_memories: Memory[];
};

type SpeechRecognitionEventLike = {
  results: ArrayLike<
    ArrayLike<{
      transcript: string;
    }>
  >;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

const STORAGE_KEY = "friday_chat_history";
const API_URL ="https://friday-ai-assistant-2a1s.onrender.com";

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  const match = /language-(\w+)/.exec(className || "");
  const language = match ? match[1] : "text";
  const code = String(children).replace(/\n$/, "");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      console.error("Could not copy code:", error);
    }
  };

  if (!match) {
    return <code className={className}>{children}</code>;
  }

  return (
    <div className="code-block-wrapper">
      <div className="code-block-header">
        <span>{language}</span>
        <button className="copy-code-button" onClick={handleCopy}>
          {copied ? "✓ Copied" : "Copy"}
        </button>
      </div>

      <SyntaxHighlighter
        language={language}
        style={oneDark}
        PreTag="div"
        showLineNumbers
        wrapLongLines
        customStyle={{
          margin: 0,
          borderRadius: "0 0 10px 10px",
          fontSize: "13px",
          padding: "16px",
          background: "#171923",
        }}
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}

function getImageSource(message: Message): string | null {
  if (!message.image) return null;

  if (message.image.startsWith("data:")) {
    return message.image;
  }

  const mimeType = message.mime_type || "image/jpeg";
  return `data:${mimeType};base64,${message.image}`;
}

function loadChats(): Chat[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
}

function App() {
  const [chats, setChats] = useState<Chat[]>(loadChats);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [regeneratingIndex, setRegeneratingIndex] = useState<number | null>(
    null
  );

  const [page, setPage] = useState<"chat" | "memories">("chat");
  const [memories, setMemories] = useState<Memory[]>([]);
  const [oldMemories, setOldMemories] = useState<Record<string, string>>({});
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memoryError, setMemoryError] = useState("");
  const [memoryContent, setMemoryContent] = useState("");
  const [memoryCategory, setMemoryCategory] = useState("general");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [savingMemory, setSavingMemory] = useState(false);

  const [isListening, setIsListening] = useState(false);
  const [speakingMessageIndex, setSpeakingMessageIndex] =
    useState<number | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
    } catch (error) {
      console.error("Could not save chat history:", error);
    }
  }, [chats]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      window.speechSynthesis?.cancel();
    };
  }, []);

  const activeChat = chats.find((chat) => chat.id === activeChatId);
  const messages = activeChat?.messages ?? [];

  const filteredChats = chats.filter((chat) => {
    const query = searchQuery.toLowerCase().trim();

    if (!query) return true;

    return (
      chat.title.toLowerCase().includes(query) ||
      chat.messages.some((message) =>
        message.content.toLowerCase().includes(query)
      )
    );
  });

  const startVoiceInput = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert(
        "Speech recognition is not supported in this browser. Please use Google Chrome."
      );
      return;
    }

    try {
      const recognition = new SpeechRecognition();

      recognition.lang = "en-IN";
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;

        setInput((previous) =>
          previous ? `${previous} ${transcript}` : transcript
        );
      };

      recognition.onerror = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch (error) {
      console.error("Voice input error:", error);
      setIsListening(false);
      recognitionRef.current = null;
      alert("Could not start the microphone. Please try again.");
    }
  };

  const speakMessage = (content: string, index: number) => {
    if (!("speechSynthesis" in window)) {
      alert("Speech output is not supported in this browser.");
      return;
    }

    if (speakingMessageIndex === index) {
      window.speechSynthesis.cancel();
      setSpeakingMessageIndex(null);
      return;
    }

    window.speechSynthesis.cancel();

    const cleanText = content
      .replace(/```[\s\S]*?```/g, "Code block omitted.")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[#*_~]/g, "");

    const utterance = new SpeechSynthesisUtterance(cleanText);

    utterance.lang = "en-IN";
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.volume = 1;

    utterance.onend = () => {
      setSpeakingMessageIndex(null);
    };

    utterance.onerror = () => {
      setSpeakingMessageIndex(null);
    };

    setSpeakingMessageIndex(index);
    window.speechSynthesis.speak(utterance);
  };

  const downloadImage = (message: Message, index: number) => {
    const imageSource = getImageSource(message);

    if (!imageSource) {
      alert("No image is available to download.");
      return;
    }

    const mimeType = message.mime_type || "image/jpeg";

    let extension = "jpg";

    if (mimeType.includes("png")) {
      extension = "png";
    } else if (mimeType.includes("webp")) {
      extension = "webp";
    } else if (mimeType.includes("gif")) {
      extension = "gif";
    }

    const link = document.createElement("a");

    link.href = imageSource;
    link.download = `friday-generated-image-${index + 1}.${extension}`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleRegenerate = async (messageIndex: number) => {
    if (!activeChat || regeneratingIndex !== null || loading) return;

    const chatId = activeChat.id;
    const originalMessage = activeChat.messages[messageIndex];
    const imagePrompt = originalMessage?.image_prompt;

    if (!imagePrompt) {
      alert(
        "This image was generated before the regenerate feature was added. Generate a new image to use Regenerate."
      );
      return;
    }

    setRegeneratingIndex(messageIndex);

    try {
      const history = activeChat.messages.slice(0, messageIndex);

      const response = await fetch(`${API_URL}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: imagePrompt,
          history,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);

        const errorMessage =
          typeof errorData?.detail === "string"
            ? errorData.detail
            : "Image regeneration failed.";

        throw new Error(errorMessage);
      }

      const data = await response.json();

      if (
        typeof data.image !== "string" ||
        data.image.length === 0
      ) {
        throw new Error(
          "Friday did not return a new image. Please try again."
        );
      }

      setChats((previousChats) =>
        previousChats.map((chat) => {
          if (chat.id !== chatId) return chat;

          const updatedMessages = [...chat.messages];

          updatedMessages[messageIndex] = {
            ...updatedMessages[messageIndex],
            content:
              data.reply ||
              updatedMessages[messageIndex].content,
            image: data.image,
            mime_type: data.mime_type || "image/jpeg",
            image_prompt: imagePrompt,
          };

          return {
            ...chat,
            messages: updatedMessages,
            updatedAt: Date.now(),
          };
        })
      );
    } catch (error) {
      console.error("Image regeneration error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Could not regenerate the image. Please try again."
      );
    } finally {
      setRegeneratingIndex(null);
    }
  };

  const fetchMemories = async () => {
    setMemoryLoading(true);
    setMemoryError("");

    try {
      const response = await fetch(`${API_URL}/memory`);

      if (!response.ok) {
        throw new Error("Could not load memories.");
      }

      const data: MemoryResponse = await response.json();

      setMemories(data.advanced_memories ?? []);
      setOldMemories(data.old_memories ?? {});
    } catch (error) {
      console.error(error);
      setMemoryError(
        "Could not connect to Friday's backend. Check whether the Python server is running."
      );
    } finally {
      setMemoryLoading(false);
    }
  };

  useEffect(() => {
    if (page === "memories") {
      fetchMemories();
    }
  }, [page]);

  const handleSend = async () => {
    const text = input.trim();

    if (!text || loading || regeneratingIndex !== null) return;

    recognitionRef.current?.stop();
    setIsListening(false);

    const userMessage: Message = {
      role: "user",
      content: text,
    };

    const chatId = activeChatId ?? crypto.randomUUID();
    const updatedMessages = [...messages, userMessage];

    setChats((prev) => {
      const existing = prev.find((chat) => chat.id === chatId);

      if (existing) {
        return prev.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                messages: updatedMessages,
                updatedAt: Date.now(),
              }
            : chat
        );
      }

      return [
        {
          id: chatId,
          title: text.slice(0, 40),
          messages: updatedMessages,
          updatedAt: Date.now(),
        },
        ...prev,
      ];
    });

    setActiveChatId(chatId);
    setInput("");
    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: text,
          history: updatedMessages,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);

        const errorMessage =
          typeof errorData?.detail === "string"
            ? errorData.detail
            : "Backend request failed.";

        throw new Error(errorMessage);
      }

      const data = await response.json();

      console.log("Friday backend response:", {
        reply: data.reply,
        hasImage: Boolean(data.image),
        mimeType: data.mime_type,
      });

      const hasImage =
        typeof data.image === "string" && data.image.length > 0;

      const assistantMessage: Message = {
        role: "assistant",
        content: data.reply || "Friday received a response.",
        image: hasImage ? data.image : undefined,
        mime_type:
          typeof data.mime_type === "string"
            ? data.mime_type
            : "image/jpeg",
        image_prompt: hasImage ? text : undefined,
      };

      setChats((prev) =>
        prev.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                messages: [...chat.messages, assistantMessage],
                updatedAt: Date.now(),
              }
            : chat
        )
      );
    } catch (error) {
      console.error("Friday chat error:", error);

      const errorMessage =
        error instanceof Error
          ? error.message
          : "Something went wrong while contacting Friday.";

      setChats((prev) =>
        prev.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                messages: [
                  ...chat.messages,
                  {
                    role: "assistant",
                    content: `Sorry, I couldn't complete your request. ${errorMessage}`,
                  },
                ],
              }
            : chat
        )
      );
    } finally {
      setLoading(false);
    }
  };

  const startNewChat = () => {
    if (regeneratingIndex !== null) return;

    window.speechSynthesis?.cancel();
    setSpeakingMessageIndex(null);

    recognitionRef.current?.stop();
    setIsListening(false);

    setPage("chat");
    setActiveChatId(null);
    setInput("");
  };

  const openChat = (chatId: string) => {
    if (loading || regeneratingIndex !== null) return;

    window.speechSynthesis?.cancel();
    setSpeakingMessageIndex(null);

    setPage("chat");
    setActiveChatId(chatId);
    setInput("");
  };

  const deleteChat = (chatId: string) => {
    if (regeneratingIndex !== null) return;

    setChats((prev) => prev.filter((chat) => chat.id !== chatId));

    if (activeChatId === chatId) {
      setActiveChatId(null);
    }
  };

  const renameChat = (chatId: string) => {
    const chat = chats.find((item) => item.id === chatId);

    if (!chat) return;

    const newTitle = window.prompt(
      "Enter a new conversation name:",
      chat.title
    );

    if (newTitle === null) return;

    const trimmedTitle = newTitle.trim();

    if (!trimmedTitle) return;

    setChats((prev) =>
      prev.map((item) =>
        item.id === chatId ? { ...item, title: trimmedTitle } : item
      )
    );
  };

  const exportChat = (chatId: string) => {
    const chat = chats.find((item) => item.id === chatId);

    if (!chat) return;

    const conversationText = [
      `Friday Conversation: ${chat.title}`,
      `Date: ${new Date(chat.updatedAt).toLocaleString()}`,
      "",
      ...chat.messages.map(
        (message) =>
          `${message.role === "user" ? "You" : "Friday"}:\n${message.content}${
            message.image ? "\n[Generated image attached]" : ""
          }\n`
      ),
    ].join("\n");

    const blob = new Blob([conversationText], {
      type: "text/plain;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    const fileName =
      chat.title.replace(/[^a-z0-9-_]/gi, "_") || "conversation";

    link.href = url;
    link.download = `${fileName}.txt`;
    link.click();

    URL.revokeObjectURL(url);
  };

  const handleSaveMemory = async () => {
    const content = memoryContent.trim();

    if (!content || savingMemory) return;

    setSavingMemory(true);
    setMemoryError("");

    try {
      const isEditing = editingId !== null;

      const response = await fetch(
        isEditing
          ? `${API_URL}/memory/${editingId}`
          : `${API_URL}/memory`,
        {
          method: isEditing ? "PUT" : "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            content,
            category: memoryCategory,
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Could not save memory.");
      }

      setMemoryContent("");
      setMemoryCategory("general");
      setEditingId(null);

      await fetchMemories();
    } catch (error) {
      setMemoryError(
        error instanceof Error ? error.message : "Could not save memory."
      );
    } finally {
      setSavingMemory(false);
    }
  };

  const handleEditMemory = (memory: Memory) => {
    setEditingId(memory.id);
    setMemoryContent(memory.content);
    setMemoryCategory(memory.category);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setMemoryContent("");
    setMemoryCategory("general");
  };

  const handleDeleteMemory = async (memoryId: number) => {
    if (!window.confirm("Are you sure you want to delete this memory?")) {
      return;
    }

    setMemoryError("");

    try {
      const response = await fetch(`${API_URL}/memory/${memoryId}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw new Error("Could not delete memory.");
      }

      if (editingId === memoryId) {
        cancelEdit();
      }

      await fetchMemories();
    } catch (error) {
      setMemoryError(
        error instanceof Error ? error.message : "Could not delete memory."
      );
    }
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">✦</div>
          <span>Friday</span>
        </div>

        <button className="new-chat" onClick={startNewChat}>
          <span>＋</span> New chat
        </button>

        <div className="sidebar-section">
          <p className="section-label">WORKSPACE</p>

          <button
            className={`nav-item ${page === "chat" ? "active" : ""}`}
            onClick={startNewChat}
          >
            ◈ <span>Chat</span>
          </button>

          <button
            className={`nav-item ${page === "memories" ? "active" : ""}`}
            onClick={() => setPage("memories")}
          >
            ◉ <span>Memories</span>
          </button>

          {page === "chat" && (
            <>
              <p className="section-label">HISTORY</p>

              <div className="history-search-wrapper">
                <input
                  type="text"
                  className="history-search"
                  placeholder="Search conversations..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />

                {searchQuery && (
                  <button
                    className="clear-search"
                    onClick={() => setSearchQuery("")}
                    title="Clear search"
                    aria-label="Clear search"
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="history-list">
                {chats.length === 0 ? (
                  <p className="empty-history">No conversations yet</p>
                ) : filteredChats.length === 0 ? (
                  <p className="empty-history">No matching conversations</p>
                ) : (
                  filteredChats.map((chat) => (
                    <div
                      key={chat.id}
                      className={`history-item ${
                        activeChatId === chat.id ? "selected" : ""
                      }`}
                    >
                      <button
                        className="history-title"
                        onClick={() => openChat(chat.id)}
                        disabled={loading || regeneratingIndex !== null}
                        title={chat.title}
                      >
                        {chat.title}
                      </button>

                      <button
                        className="rename-chat"
                        onClick={() => renameChat(chat.id)}
                        title="Rename conversation"
                        aria-label="Rename conversation"
                      >
                        ✎
                      </button>

                      <button
                        className="export-chat"
                        onClick={() => exportChat(chat.id)}
                        title="Export conversation"
                        aria-label="Export conversation"
                      >
                        ↓
                      </button>

                      <button
                        className="delete-chat"
                        onClick={() => deleteChat(chat.id)}
                        title="Delete conversation"
                        aria-label="Delete conversation"
                        disabled={regeneratingIndex !== null}
                      >
                        ×
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          <button className="nav-item">
            ⚙ <span>Settings</span>
          </button>
        </div>

        <div className="sidebar-bottom">
          <div className="profile">
            <div className="avatar">U</div>
            <div className="profile-info">
              <strong>My Account</strong>
              <small>Free workspace</small>
            </div>
            <span className="profile-menu">···</span>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="mobile-brand">✦ Friday</div>
          <span className="model-label">
            <span className="status-dot"></span> Friday AI
          </span>
        </header>

        {page === "memories" ? (
          <div className="memory-page">
            <div className="memory-heading">
              <h1>My Memories</h1>
              <p>
                Information Friday remembers to make your conversations more
                helpful.
              </p>
            </div>

            <div className="memory-form">
              <h2>{editingId ? "Edit memory" : "Add a new memory"}</h2>

              <textarea
                value={memoryContent}
                onChange={(e) => setMemoryContent(e.target.value)}
                placeholder="Example: I am learning Python..."
                rows={3}
                maxLength={1000}
              />

              <select
                value={memoryCategory}
                onChange={(e) => setMemoryCategory(e.target.value)}
              >
                <option value="general">General</option>
                <option value="education">Education</option>
                <option value="projects">Projects</option>
                <option value="preferences">Preferences</option>
                <option value="interests">Interests</option>
              </select>

              <div className="memory-form-actions">
                {editingId !== null && (
                  <button className="memory-cancel" onClick={cancelEdit}>
                    Cancel
                  </button>
                )}

                <button
                  className="memory-save"
                  onClick={handleSaveMemory}
                  disabled={!memoryContent.trim() || savingMemory}
                >
                  {savingMemory
                    ? "Saving..."
                    : editingId !== null
                    ? "Update memory"
                    : "Save memory"}
                </button>
              </div>
            </div>

            {memoryError && (
              <div className="memory-error">{memoryError}</div>
            )}

            <div className="memory-list-heading">
              <h2>Saved memories</h2>
              <button onClick={fetchMemories} disabled={memoryLoading}>
                ↻ Refresh
              </button>
            </div>

            {memoryLoading ? (
              <p className="memory-status">Loading memories...</p>
            ) : memories.length === 0 ? (
              <div className="memory-empty">
                <span>◉</span>
                <h3>No memories saved yet</h3>
                <p>Add information above to help Friday remember you.</p>
              </div>
            ) : (
              <div className="memory-list">
                {memories.map((memory) => (
                  <div className="memory-card" key={memory.id}>
                    <div className="memory-card-top">
                      <span className="memory-category">
                        {memory.category}
                      </span>
                      <span className="memory-id">#{memory.id}</span>
                    </div>

                    <p>{memory.content}</p>

                    <div className="memory-card-actions">
                      <button onClick={() => handleEditMemory(memory)}>
                        ✎ Edit
                      </button>

                      <button
                        className="memory-delete"
                        onClick={() => handleDeleteMemory(memory.id)}
                      >
                        × Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {Object.keys(oldMemories).length > 0 && (
              <div className="legacy-memory-section">
                <h2>Previously saved information</h2>

                {Object.entries(oldMemories).map(([key, value]) => (
                  <div className="legacy-memory" key={key}>
                    <strong>{key}</strong>
                    <span>{value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="chat-area">
              {messages.length === 0 ? (
                <div className="welcome">
                  <div className="welcome-icon">✦</div>
                  <h1>What can I help you with?</h1>

                  <p>
                    Your AI workspace for ideas, learning, problem-solving and
                    creativity.
                  </p>

                  <div className="suggestions">
                    <button
                      onClick={() =>
                        setInput("Explain artificial intelligence")
                      }
                    >
                      <span>◈</span>
                      <strong>Learn something</strong>
                      <small>Explore a new topic</small>
                    </button>

                    <button
                      onClick={() =>
                        setInput("Help me write a Python program")
                      }
                    >
                      <span>⌘</span>
                      <strong>Write code</strong>
                      <small>Build or debug code</small>
                    </button>

                    <button
                      onClick={() =>
                        setInput("Help me brainstorm project ideas")
                      }
                    >
                      <span>✧</span>
                      <strong>Brainstorm</strong>
                      <small>Discover new ideas</small>
                    </button>

                    <button
                      onClick={() => setInput("Summarize a topic for me")}
                    >
                      <span>▤</span>
                      <strong>Summarize</strong>
                      <small>Make things simpler</small>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="messages">
                  {messages.map((message, index) => (
                    <div key={index} className={`message ${message.role}`}>
                      {message.role === "assistant" && (
                        <div className="message-avatar">✦</div>
                      )}

                      <div className="message-content">
                        {message.role === "assistant" ? (
                          <>
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              components={{
                                pre: ({ children }) => <>{children}</>,
                                code: ({ className, children }) => (
                                  <CodeBlock className={className}>
                                    {children}
                                  </CodeBlock>
                                ),
                              }}
                            >
                              {message.content}
                            </ReactMarkdown>

                            {getImageSource(message) && (
                              <>
                                <div className="generated-image-wrapper">
                                  <img
                                    className="generated-image"
                                    src={getImageSource(message) as string}
                                    alt="Image generated by Friday"
                                    loading="lazy"
                                    onError={(event) => {
                                      console.error(
                                        "Generated image could not be displayed."
                                      );
                                      event.currentTarget.alt =
                                        "Unable to display the generated image.";
                                    }}
                                  />
                                </div>

                                <div className="image-actions">
                                  <button
                                    className="image-action-button"
                                    onClick={() =>
                                      downloadImage(message, index)
                                    }
                                    type="button"
                                  >
                                    ↓ Download
                                  </button>

                                  <button
                                    className="image-action-button image-regenerate-button"
                                    onClick={() => handleRegenerate(index)}
                                    disabled={
                                      regeneratingIndex !== null || loading
                                    }
                                    type="button"
                                  >
                                    {regeneratingIndex === index
                                      ? "⟳ Regenerating..."
                                      : "⟳ Regenerate"}
                                  </button>
                                </div>
                              </>
                            )}

                            <div className="message-actions">
                              <button
                                className="speak-button"
                                onClick={() =>
                                  speakMessage(message.content, index)
                                }
                                title={
                                  speakingMessageIndex === index
                                    ? "Stop speaking"
                                    : "Listen to response"
                                }
                              >
                                {speakingMessageIndex === index
                                  ? "■ Stop"
                                  : "🔊 Listen"}
                              </button>
                            </div>
                          </>
                        ) : (
                          <p>{message.content}</p>
                        )}
                      </div>
                    </div>
                  ))}

                  {loading && (
                    <div className="message assistant">
                      <div className="message-avatar">✦</div>
                      <div className="message-content typing-indicator">
                        Friday is thinking...
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="chat-input-area">
              <div className="chat-input-wrapper">
                <textarea
                  className="chat-input"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder="Message Friday..."
                  rows={1}
                  disabled={loading || regeneratingIndex !== null}
                />

                <div className="chat-input-actions">
                  <button
                    className={`voice-input-button ${
                      isListening ? "listening" : ""
                    }`}
                    onClick={startVoiceInput}
                    type="button"
                    disabled={loading || regeneratingIndex !== null}
                    title={isListening ? "Stop listening" : "Speak to Friday"}
                    aria-label={
                      isListening ? "Stop listening" : "Speak to Friday"
                    }
                  >
                    {isListening ? "■ Stop" : "🎙 Voice"}
                  </button>

                  <button
                    className="send-button"
                    onClick={() => void handleSend()}
                    disabled={
                      !input.trim() || loading || regeneratingIndex !== null
                    }
                    type="button"
                  >
                    {loading ? "Sending..." : "Send ↑"}
                  </button>
                </div>
              </div>

              <p className="input-disclaimer">
                Friday can make mistakes. Check important information.
              </p>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default App;