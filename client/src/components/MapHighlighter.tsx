import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

interface MapHighlighterProps {
  map: L.Map | null;
  action: any;
}

const MapHighlighter: React.FC<MapHighlighterProps> = ({ map, action }) => {
  const highlightLayerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!map) return;

    // Initialize highlight layer if needed
    if (!highlightLayerRef.current) {
      highlightLayerRef.current = L.layerGroup().addTo(map);
    }

    const highlightLayer = highlightLayerRef.current;

    // Clear previous highlights
    highlightLayer.clearLayers();

    if (action) {
      console.log('🎯 Processing AI map action:', action);

      if (action.action === 'highlight' && action.ids && action.ids.length > 0) {
        showHighlights(action, highlightLayer, map);
      } else if (action.action === 'summarise' && action.summary) {
        showSummaryPopup(action.summary, map);
      } else if (action.action === 'zoom' && action.ids && action.ids.length > 0) {
        // Just center the map for now
        map.setView([-30.0346, -51.2177], 13);
      }
    }

    return () => {
      if (highlightLayerRef.current) {
        map.removeLayer(highlightLayerRef.current);
        highlightLayerRef.current = null;
      }
    };
  }, [map, action]);

  const showHighlights = (action: any, highlightLayer: L.LayerGroup, map: L.Map) => {
    const { ids, layer: layerName } = action;
    
    // Create visual indicators for found features
    ids.forEach((id: number, index: number) => {
      // Create random positions around Porto Alegre center for demonstration
      const centerLat = -30.0346;
      const centerLng = -51.2177;
      const offsetLat = centerLat + (Math.random() - 0.5) * 0.15;
      const offsetLng = centerLng + (Math.random() - 0.5) * 0.15;

      const marker = L.circleMarker([offsetLat, offsetLng], {
        radius: 12,
        fillColor: '#ffff00',
        color: '#ff6600',
        weight: 3,
        opacity: 1,
        fillOpacity: 0.8
      });

      marker.bindPopup(`
        <div style="font-family: sans-serif;">
          <div style="font-weight: bold; color: #1f2937; margin-bottom: 4px;">AI Found Feature</div>
          <div style="font-size: 14px; color: #6b7280;">Layer: ${layerName}</div>
          <div style="font-size: 14px; color: #6b7280;">Feature ID: ${id}</div>
        </div>
      `);

      marker.addTo(highlightLayer);

      // Animate marker appearance
      setTimeout(() => {
        marker.openPopup();
        setTimeout(() => marker.closePopup(), 2000);
      }, index * 300);
    });

    // Auto-clear highlights after 8 seconds
    setTimeout(() => {
      highlightLayer.clearLayers();
    }, 8000);
  };

  const showSummaryPopup = (summary: string, map: L.Map) => {
    const popup = L.popup({
      closeOnClick: true,
      autoClose: true,
      closeButton: true
    })
      .setLatLng([-30.0346, -51.2177])
      .setContent(`
        <div style="max-width: 250px; font-family: sans-serif;">
          <div style="font-weight: bold; color: #2563eb; margin-bottom: 8px;">AI Analysis</div>
          <div style="font-size: 14px; line-height: 1.4; color: #1f2937;">${summary}</div>
        </div>
      `)
      .openOn(map);

    // Auto-close after 6 seconds
    setTimeout(() => {
      map.closePopup(popup);
    }, 6000);
  };

  return null; // This component only handles map interactions
};

export default MapHighlighter;