import React, { useState } from 'react';

// https://store.bblcdn.eu/s8/default/903b60b06ac142e9b1b49ad53cfa4c82/Bambu_PLA_Basic_Hex_Code.pdf
// https://store.bblcdn.eu/s8/default/f131f643495b417197832b291fc7b068/Bambu_PLA_Matte_Hex_Code.pdf
const palette = {
  "PLA Basic": {
    "Jade White": "#FFFFFF",
    "Beige": "#F7E6DE",
    "Light Gray": "#D1D3D5",
    "Silver": "#A6A9AA",
    "Gray": "#8E9089",
    "Magenta": "#EC008C",
    "Pink": "#F55A74",
    "Hot Pink": "#F5547C",
    "Orange": "#FF6A13",
    "Pumpkin Orange": "#FF9016",
    "Gold": "#E4BD68",
    "Sunflower Yellow": "#FEC600",
    "Yellow": "#F4EE2A",
    "Bright Green": "#BECF00",
    "Bambu Green": "#00AE42",
    "Mistletoe Green": "#3F8E43",
    "Bronze": "#847D48",
    "Cocoa Brown": "#6F5034",
    "Brown": "#9D432C",
    "Maroon Red": "#9D2235",
    "Red": "#C12E1F",
    "Turquoise": "#00B1B7",
    "Cyan": "#0086D6",
    "Blue": "#0A2989",
    "Cobalt Blue": "#0056B8",
    "Purple": "#5E43B7",
    "Indigo Purple": "#482960",
    "Blue Grey": "#5B6579",
    "Dark Gray": "#545454",
    "Black": "#000000"
  },
  "PLA Matte": {
    "Ivory White": "#FFFFFF",
    "Bone White": "#CBC6B8",
    "Desert Tan": "#E8DBB7",
    "Latte Brown": "#D3B7A7",
    "Caramel": "#AE835B",
    "Terracotta": "#B15533",
    "Dark Brown": "#7D6556",
    "Dark Chocolate": "#4D3324",
    "Lilac Purple": "#AE96D4",
    "Sakura Pink": "#E8AFCF",
    "Mandarin Orange": "#F99963",
    "Lemon Yellow": "#F7D959",
    "Plum": "#950051",
    "Scarlet Red": "#DE4343",
    "Dark Red": "#BB3D43",
    "Dark Green": "#68724D",
    "Grass Green": "#61C680",
    "Apple Green": "#C2E189",
    "Ice Blue": "#A3D8E1",
    "Sky Blue": "#56B7E6",
    "Marine Blue": "#0078BF",
    "Dark Blue": "#042F56",
    "Ash Gray": "#9B9EA0",
    "Nardo Gray": "#757575",
    "Charcoal": "#000000"
  }
};

export default function FilamentColor({ label, value, onChange }) {
  const [series, setSeries] = useState('PLA Basic');
  const hex = value.toUpperCase();
  const match = [series, ...Object.keys(palette)].find(line => Object.values(palette[line]).includes(hex));
  const name = match && Object.keys(palette[match]).find(key => palette[match][key] === hex);
  return <details className="filament">
    <summary>
      {label} <i style={{ background: hex }} />
      <span>{name ? match + ' · ' + name : '직접 지정'} <code>{hex}</code></span>
    </summary>
    <div className="filament-tools">
      <strong>Bambu Lab</strong>
      <select aria-label={label + ' 필라멘트 종류'} value={series} onChange={e => setSeries(e.target.value)}>
        {Object.keys(palette).map(line => <option key={line}>{line}</option>)}
      </select>
      <label>직접 지정 <input type="color" aria-label={label + ' 직접 지정'} value={value} onChange={e => onChange(e.target.value)} /></label>
    </div>
    <div className="filament-grid">
      {Object.entries(palette[series]).map(([title, color]) =>
        <button type="button" key={title} title={title + ' ' + color} aria-pressed={hex === color}
          onClick={() => onChange(color.toLowerCase())}>
          <i style={{ background: color }} />{title}
        </button>)}
    </div>
  </details>;
}
