import { IconGrid, IconLayers, IconTag, IconSparkle } from "./Icons.jsx";

export default function WelcomeScreen({ onLogin, onRegister, onGuest }) {
  return (
    <main className="grovia-welcome-screen">
      <div className="welcome-glow welcome-glow-one" />
      <div className="welcome-glow welcome-glow-two" />
      <section className="welcome-panel">
        <div className="eyebrow"><IconSparkle size={13} /> GROVIA AI · YOUR SMART GROCERY PLATFORM</div>
        <div className="welcome-logo"><span>g</span></div>
        <h1>Good food starts<br /><em>with Grovia.</em></h1>
        <p>Explore everyday groceries, discover fresh deals, and get thoughtful AI help for your next meal.</p>
        <div className="welcome-actions">
          <button className="btn-primary" type="button" onClick={onLogin}>Log in</button>
          <button className="catalog-btn" type="button" onClick={onRegister}>Create account</button>
        </div>
        <button className="welcome-guest" type="button" onClick={onGuest}>Continue as Guest <span>→</span></button>
        <div className="welcome-highlights">
          <span><IconGrid size={15} /> 5,000+ products</span>
          <span><IconTag size={15} /> Live deals</span>
          <span><IconLayers size={15} /> Smart combos</span>
        </div>
      </section>
    </main>
  );
}
