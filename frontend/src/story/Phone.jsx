import SatMap from './SatMap.jsx';

export default function Phone({ mapRef, appRef, glareRef }) {
  return (
    <div className="phone">
      <i className="phone-btn b1" /><i className="phone-btn b2" /><i className="phone-btn b3" />
      <div className="phone-screen">
        <div className="phone-app" ref={appRef}>
          <div className="pa-status"><span>9:41</span><span>●●● ▮</span></div>
          <div className="pa-head"><b>❄ FrostGuard</b><span>LIVE</span></div>
          <div className="pa-big"><small>FLEET STATUS</small><b>8 trucks</b><em>6 within −18 °C · 1 warning · 1 critical</em></div>
          <div className="pa-tiles">
            {[['TN-38-CB-4721', '−19.6°', '#12A36A'], ['TN-33-CC-204', '−20.5°', '#12A36A'], ['TN-39-CC-735', '−14.9°', '#D92D3F']].map(([a, b, c]) => (
              <div key={a} className="pa-tile"><span className="dot" style={{ background: c }} /><b>{a}</b><i style={{ color: c }}>{b}</i></div>
            ))}
          </div>
          <svg className="pa-chart" viewBox="0 0 240 70"><path d="M0 48 C30 40 40 52 70 36 S120 20 150 34 S200 50 240 22" fill="none" stroke="#0A8FB8" strokeWidth="3" /><path d="M0 48 C30 40 40 52 70 36 S120 20 150 34 S200 50 240 22 V70 H0Z" fill="#0A8FB8" opacity=".12" /></svg>
          <div className="pa-tabs"><span className="on">Home</span><span className="tapme">Map</span><span>Alerts</span></div>
        </div>
        <div className="phone-map" ref={mapRef}><SatMap compact /><div className="pm-bar"><b>Live fleet map</b><span>8 vehicles</span></div></div>
        <i className="phone-notch" /><div className="phone-glare" ref={glareRef} />
      </div>
    </div>
  );
}
