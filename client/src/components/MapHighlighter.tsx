import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import * as turf from '@turf/turf';

interface HighlightFeature {
  id: string;
  name: string;
  type?: string;
  layer: string;
  lat: number;
  lng: number;
  floodRisk?: string | null;
  landslideRisk?: string | null;
}

interface MapHighlighterProps {
  map: L.Map | null;
  action: any;
}

// Color a facility by its most severe hazard (flood = blue, landslide = amber).
function riskColor(f: HighlightFeature): string {
  if (f.floodRisk === 'high') return '#1d4ed8';
  if (f.landslideRisk === 'high') return '#b45309';
  if (f.floodRisk === 'medium') return '#3b82f6';
  if (f.landslideRisk === 'medium') return '#d97706';
  return '#6b7280';
}

const escapeHtml = (s: string) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

const cap = (s?: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '—');

function popupHtml(index: number, f: HighlightFeature): string {
  const risk = [
    f.floodRisk ? `Flood: <b>${cap(f.floodRisk)}</b>` : '',
    f.landslideRisk ? `Landslide: <b>${cap(f.landslideRisk)}</b>` : '',
  ].filter(Boolean).join(' &middot; ');
  return `<div style="font-family: sans-serif; min-width: 180px;">
    <div style="font-weight: 600; color: #111827; margin-bottom: 4px;">${index + 1}. ${escapeHtml(f.name)}</div>
    ${f.type ? `<div style="font-size: 12px; color: #6b7280; margin-bottom: 4px; text-transform: capitalize;">${escapeHtml(f.type)}</div>` : ''}
    ${risk ? `<div style="font-size: 13px; color: #374151;">${risk}</div>` : ''}
  </div>`;
}

function numberedIcon(index: number, color: string): L.DivIcon {
  return L.divIcon({
    className: 'ai-highlight-pin',
    html: `<div style="background:${color};width:24px;height:24px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;">
        <span style="transform:rotate(45deg);color:#fff;font:bold 12px sans-serif;">${index + 1}</span>
      </div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 24],
    popupAnchor: [0, -22],
  });
}

const MapHighlighter: React.FC<MapHighlighterProps> = ({ map, action }) => {
  const highlightLayerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!map) return;
    if (!highlightLayerRef.current) {
      highlightLayerRef.current = L.layerGroup().addTo(map);
    }
    const layer = highlightLayerRef.current;
    layer.clearLayers();

    if (!action) return;

    const features: HighlightFeature[] = Array.isArray(action.features)
      ? action.features.filter((f: any) => typeof f.lat === 'number' && typeof f.lng === 'number')
      : [];

    if (features.length === 0) return;

    const markerById = new Map<string, L.Marker>();
    const positions: [number, number][] = [];

    features.forEach((f, i) => {
      const pos: [number, number] = [f.lat, f.lng];
      positions.push(pos);
      const marker = L.marker(pos, { icon: numberedIcon(i, riskColor(f)) })
        .bindPopup(popupHtml(i, f));
      marker.addTo(layer);
      markerById.set(f.id, marker);
    });

    // Risk-zone perimeter: outline the actual hazard polygons containing these facilities.
    if (action.hazardFocus) {
      void addPerimeter(action.hazardFocus, features, layer);
    }

    // Focus a single facility (a chat card was clicked) vs fit to all.
    const focusId: string | undefined = action.focusFeatureId;
    const focused = focusId ? features.find((f) => f.id === focusId) : undefined;
    if (focused) {
      map.setView([focused.lat, focused.lng], 16, { animate: true });
      markerById.get(focused.id)?.openPopup();
    } else if (positions.length > 0) {
      map.fitBounds(L.latLngBounds(positions).pad(0.15), { maxZoom: 15 });
    }
  }, [map, action]);

  return null;
};

// Fetch the relevant hazard GeoJSON, keep only polygons that contain a highlighted facility,
// and draw a clean soft outline (the real "perimeter" the facilities sit in).
async function addPerimeter(
  hazardFocus: { hazard: 'flood' | 'landslide'; level: 'high' | 'medium' | 'all' },
  features: HighlightFeature[],
  layer: L.LayerGroup,
): Promise<void> {
  try {
    const prefix = hazardFocus.hazard === 'landslide' ? 'landslide' : 'flooding';
    const level = hazardFocus.level === 'all' ? 'high' : hazardFocus.level;
    const res = await fetch(`/data/${prefix}_${level}.geojson`);
    if (!res.ok) return;
    const gj = await res.json();
    const polys = (gj.features || []).filter((poly: any) => {
      if (!poly?.geometry) return false;
      return features.some((f) => {
        try {
          return turf.booleanPointInPolygon(turf.point([f.lng, f.lat]), poly as any);
        } catch {
          return false;
        }
      });
    });
    if (polys.length === 0) return;
    const color = hazardFocus.hazard === 'landslide' ? '#b45309' : '#2563eb';
    const outline = L.geoJSON({ type: 'FeatureCollection', features: polys } as any, {
      style: { color, weight: 2, opacity: 0.9, fillColor: color, fillOpacity: 0.12 },
    });
    outline.addTo(layer);
    outline.bringToBack();
  } catch {
    // perimeter is best-effort; markers still render
  }
}

export default MapHighlighter;
