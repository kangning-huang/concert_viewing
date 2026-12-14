import { Fragment, useCallback, useState } from "react";
import { StageCanvas } from "./scene/StageCanvas.jsx";
import { SeatMap } from "./ui/SeatMap.jsx";
import { SeatSheet } from "./ui/SeatSheet.jsx";
import { VENUES, sectionName } from "./venues.js";
import { CUES, CUE_ORDER } from "./stage/JokerXueStage.jsx";
import { seatMetrics } from "./metrics.js";

const LAND_MS = 200;
const params = new URLSearchParams(window.location.search);
const CITY_PATH = { nest: "beijing", wuxi: "wuxi", ganzhou: "ganzhou", kunming: "kunming", sanya: "sanya" };
const pathVenue = Object.entries(CITY_PATH).find(([, slug]) => new RegExp(`/${slug}/?$`).test(location.pathname))?.[0] ?? null;
const venue = VENUES[params.get("venue") ?? pathVenue] ?? VENUES.nest;
const hero = params.has("cam");
// ?seat=<section id> opens straight on that seat (review screenshots, scripts/shot.mjs)
const deepPov = venue.povs?.[params.get("pov")] ?? (venue.byId(params.get("seat")) ? params.get("seat") : undefined);
document.title = venue.meta.pageTitle;

const CITIES = [
  { id: "nest", label: "北京站" },
  { id: "wuxi", label: "无锡站" },
  { id: "ganzhou", label: "赣州站" },
  { id: "kunming", label: "昆明站" },
  { id: "sanya", label: "三亚站" },
];

// phase: map → flyin → land → pov → flyout → map
export default function App() {
  const [phase, setPhase] = useState(deepPov ? "flyin" : "map");
  const [section, setSection] = useState(venue.byId(deepPov ?? venue.defaultId));
  const [cue, setCue] = useState("title");
  const onArrived = useCallback(() => {
    setPhase("land");
    setTimeout(() => setPhase("pov"), LAND_MS);
  }, []);
  const onReturned = useCallback(() => setPhase("map"), []);
  const pick = (s) => setSection(s);
  const go = () => {
    setCue("title");
    setPhase("flyin");
  };
  const m = seatMetrics(section, venue);
  const onMap = phase === "map", inPov = phase === "pov";
  if (hero) return <main className="app"><StageCanvas venue={venue} phase="pov" section={section} cue={CUES[params.get("cue")] ? params.get("cue") : "title"} onArrived={onArrived} onReturned={onReturned} /></main>;
  return (
    <main className="app">
      <StageCanvas venue={venue} phase={phase === "land" ? "pov" : phase} section={section} cue={cue} onArrived={onArrived} onReturned={onReturned} />
      <SeatMap venue={venue} selected={section} onSelect={pick} leaving={!onMap} />
      <div className={`masthead ${onMap ? "" : "hide"}`}>
        <h1>{venue.meta.title}</h1>
        <p className="artist">薛之谦 · 万兽之王巡回演唱会</p>
        <p className="dates">{venue.meta.dates.map((d, i) => <Fragment key={d}>{i > 0 && <br />}{d}</Fragment>)}</p>
        <p className="venue">{venue.meta.place}</p>
        <nav className="venue-switch" aria-label="切换城市">
          {CITIES.map((c) => (c.id === venue.id
            ? <span key={c.id} className="here">{c.label}</span>
            : <a key={c.id} href={pathVenue ? `../${CITY_PATH[c.id]}/` : `?venue=${c.id}`}>{c.label}</a>))}
        </nav>
      </div>
      {onMap && (
        <section className="pick-card">
          <div className="quick">
            {venue.quick.map((id) => {
              const s = venue.byId(id);
              return <button key={id} className={section.id === id ? "on" : ""} onClick={() => pick(s)}>{sectionName(s)}</button>;
            })}
          </div>
          <div className="pick-row">
            <div>
              <h2>{sectionName(section)}</h2>
              <p>{m.zone} · ¥{m.price_cny} <small>示意价</small></p>
            </div>
            <button className="go" onClick={go}>进入视角</button>
          </div>
        </section>
      )}
      {inPov && (
        <>
          <nav className="cues" aria-label="演出段落">
            {CUE_ORDER.map((c) => <button key={c} className={cue === c ? "on" : ""} onClick={() => setCue(c)}>{CUES[c].label}</button>)}
          </nav>
          <SeatSheet venue={venue} section={section} onChange={() => setPhase("flyout")} />
          <p className="drag-hint">拖动画面环顾四周</p>
        </>
      )}
    </main>
  );
}
