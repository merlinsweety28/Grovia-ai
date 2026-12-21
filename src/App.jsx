import { useEffect, useState } from "react";
import "./App.css";
import "./theme.css";

const features = [
  { icon: "▤", title: "Smart shopping list", desc: "Organize your weekly grocery essentials intelligently.", tag: "SHOP SMART", prompt: "Help me create a smart weekly grocery list" },
  { icon: "₹", title: "Smart budget", desc: "Plan grocery expenses and stay on top of spending.", tag: "SPEND WELL", prompt: "Help me plan groceries under ₹2000" },
  { icon: "✳", title: "Healthy meal planner", desc: "Find balanced meals for every day of the week.", tag: "EAT WELL", prompt: "Suggest high-protein vegetarian meals" },
  { icon: "◫", title: "Pantry management", desc: "Keep track of what you have and reduce food waste.", tag: "WASTE LESS", prompt: "Help me reduce food waste with my pantry" },
];
const suggestions = ["Create a grocery list under ₹2000", "Suggest high-protein vegetarian meals", "Give me 15-minute dinner ideas", "Suggest healthy breakfast options", "Help me reduce food waste"];
const navGroups = [{ label: "WORKSPACE", items: [["⌂", "Chat"], ["▤", "Shopping Lists"], ["₹", "Budget Planner"], ["✳", "Meal Planner"], ["◫", "Pantry Management"]] }];

function BrandMark() { return <span className="brand-mark" aria-hidden="true"><span>g</span><i /></span>; }

function App() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem("grovia-theme") === "light" ? "light" : "dark"; }
    catch { return "dark"; }
  });
  const [active, setActive] = useState("Chat");
  useEffect(() => {
    document.documentElement.style.colorScheme = theme;
    try { localStorage.setItem("grovia-theme", theme); } catch { /* Storage may be unavailable in private contexts. */ }
  }, [theme]);
  const sendMessage = (text) => {
    if (!text.trim()) return;
    setMessages((prev) => [...prev, { sender: "user", text: text.trim() }, { sender: "bot", text: "I’m getting your grocery plan together. This is a sample response for the Grovia prototype; an AI model is not connected yet." }]);
    setInput("");
  };
  const newChat = () => { setMessages([]); setInput(""); setActive("Chat"); };
  return (
    <div className={`app theme-${theme}`}>
      <aside className="sidebar">
        <button className="brand lockup" onClick={newChat} aria-label="Grovia home"><BrandMark /><span className="brand-copy"><b>grovia</b><small>SMART GROCERY OS</small></span></button>
        <button className="new-chat" onClick={newChat}><span>＋</span> New chat <kbd>⌘ K</kbd></button>
        {navGroups.map((group) => <div className="nav-group" key={group.label}><div className="side-heading">{group.label}</div>{group.items.map(([icon, label]) => <button key={label} className={`nav-item ${active === label ? "selected" : ""}`} onClick={() => { setActive(label); if (label !== "Chat") setInput(`Help me with ${label.toLowerCase()}`); }}><span className="nav-icon">{icon}</span>{label}{label === "Shopping Lists" && <span className="nav-count">2</span>}</button>)}</div>)}
        <div className="nav-group recent"><div className="side-heading">RECENT CHATS</div><button className="nav-item recent-item" onClick={() => setActive("Chat")}><span className="nav-icon">◷</span>Weekly meal prep</button><button className="nav-item recent-item" onClick={() => setActive("Chat")}><span className="nav-icon">◷</span>Pantry essentials</button></div>
        <div className="sidebar-footer"><button className="nav-item"><span className="nav-icon">⚙</span>Settings</button><div className="profile"><div className="avatar">A</div><div><b>Alex Morgan</b><small>Personal account</small></div><span className="more">···</span></div></div>
      </aside>
      <main className="main">
        <header className="topbar"><div className="mobile-brand"><BrandMark /><b>grovia</b></div><div className="crumb"><span>Workspace</span><i>/</i><b>{active}</b></div><div className="top-actions"><span className="online"><i /> AI assistant online</span><button className="theme-toggle" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} aria-pressed={theme === "light"} title={`${theme === "dark" ? "Dark" : "Light"} mode active`}><span key={theme} className="theme-symbol" aria-hidden="true">{theme === "dark" ? "☾" : "☼"}</span></button><button className="settings-btn" aria-label="Settings">⚙</button></div></header>
        <section className={`content ${messages.length ? "chat-mode" : ""}`}>
          {messages.length === 0 ? <div className="welcome-wrap"><div className="eyebrow"><span className="spark">✦</span> GROVIA AI <i /> YOUR SMART GROCERY ASSISTANT</div><div className="hero-mark"><BrandMark /><span className="orbit orbit-one"/><span className="orbit orbit-two"/></div><h1>Your Smart Grocery<br/><em>Assistant</em></h1><p className="intro">Plan smarter, shop better and make everyday grocery<br className="desktop-break"/> decisions effortlessly.</p>
            <div className="feature-grid">{features.map((feature, i) => <button className="feature-card" key={feature.title} onClick={() => { setInput(feature.prompt); document.querySelector(".composer input")?.focus(); }}><div className={`feature-icon icon-${i}`}>{feature.icon}</div><span className="feature-tag">{feature.tag}</span><h2>{feature.title}</h2><p>{feature.desc}</p><span className="card-arrow">↗</span></button>)}</div>
            <div className="suggestion-row"><span className="suggestion-label">TRY ASKING</span><div className="chips">{suggestions.map((s) => <button key={s} className="chip" onClick={() => sendMessage(s)}>{s}<span>↗</span></button>)}</div></div>
          </div> : <div className="messages">{messages.map((message, i) => <div key={i} className={`message ${message.sender}`}>{message.sender === "bot" && <div className="bot-avatar"><BrandMark /></div>}<div className="message-body"><small>{message.sender === "bot" ? "GROVIA · SAMPLE RESPONSE" : "YOU"}</small><p>{message.text}</p></div></div>)}</div>}
        </section>
        <div className="composer-wrap"><div className="composer"><input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") sendMessage(input); }} placeholder="Ask Grovia anything..." aria-label="Message Grovia"/><div className="composer-tools"><button className="language" aria-label="Language">文 <span>EN</span>⌄</button><span className="tool-divider"/><button className="mic" aria-label="Microphone (visual control only)">♩</button><button className="send-button" onClick={() => sendMessage(input)} aria-label="Send message">↗</button></div></div><p className="composer-note"><span>✦</span> Grovia can make mistakes. Responses are samples for this prototype.</p></div>
      </main>
    </div>
  );
}
export default App;
