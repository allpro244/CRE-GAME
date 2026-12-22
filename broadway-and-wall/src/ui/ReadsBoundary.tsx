import { Component, Fragment, type ReactNode } from "react";
import { nativeReadsSubscribe } from "@/iface/runtime";

/**
 * A SCREEN WAITING ON THE ENGINE. On the desktop the screens' reads are answered by the native engine by message, so
 * the first render of a new screen can ask a read that is not answered yet; a read with no safe empty value throws.
 * This keeps that from unmounting the whole page: the screen shows nothing for a moment and renders again when the
 * engine's answers land (or after a short wait), up to a few tries; a fault that persists says so.
 */
export default class ReadsBoundary extends Component<{ children: ReactNode }, { err: Error | null; tries: number }> {
  state = { err: null as Error | null, tries: 0 };
  private unsub: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(err: Error) {
    console.error("screen fault:", err);
    if (this.state.tries >= 20) return;
    const retry = () => { this.clear(); this.setState((s) => ({ err: null, tries: s.tries + 1 })); };
    this.clear();
    this.unsub = nativeReadsSubscribe(retry);
    this.timer = setTimeout(retry, 400);
  }
  componentDidUpdate(_p: unknown, prev: { err: Error | null }) {
    // a clean render resets the count
    if (!this.state.err && prev.err === null && this.state.tries > 0 && !this.timer) this.state.tries = 0;
  }
  componentWillUnmount() { this.clear(); }
  private clear() { this.unsub?.(); this.unsub = null; if (this.timer) clearTimeout(this.timer); this.timer = null; }
  render() {
    // no element of its own: a card must stay a direct child of .app, which is how only the first is drawn and how
    // CardQueue counts the rest (hud.css). A wrapper here stacked two cards and hid the count.
    if (!this.state.err) return <Fragment key={this.state.tries}>{this.props.children}</Fragment>;
    if (this.state.tries < 20) return null;
    return (
      <div className="map-fault-card" role="alert" style={{ position: "fixed", right: 16, top: 80, zIndex: 50, maxWidth: 360 }}>
        <div className="modal-sub">This screen hit a fault: <span className="mono">{this.state.err.message}</span></div>
        <button type="button" className="btn" onClick={() => this.setState({ err: null, tries: 0 })}>Try again</button>
      </div>
    );
  }
}
