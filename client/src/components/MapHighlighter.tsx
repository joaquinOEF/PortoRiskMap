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

      if (action.action === 'highlight') {
        // For highlight actions, show markers for coordinates or fallback to IDs
        if (action.coordinates && action.coordinates.length > 0) {
          console.log('🎯 Showing coordinates from highlight action:', action.coordinates);
          showHighlights(action, highlightLayer, map);
        } else if (action.ids && action.ids.length > 0) {
          showHighlights(action, highlightLayer, map);
        }
      } else if (action.action === 'summarise') {
        // For summarise actions with coordinates, show them as highlights
        if (action.coordinates && action.coordinates.length > 0) {
          console.log('🎯 Showing coordinates from summarise action:', action.coordinates);
          showHighlights(action, highlightLayer, map);
        } else if (action.summary) {
          showSummaryPopup(action.summary, map);
        }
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
    const { ids, layer: layerName, coordinates, summary } = action;
    
    // If we have specific coordinates from the AI response, use them
    const coordinatesArray = coordinates || [];
    let markerPositions: [number, number][] = [];
    
    if (coordinatesArray.length > 0) {
      // Use actual coordinates provided by AI
      markerPositions = coordinatesArray.map((coord: any) => [coord.lat, coord.lng]);
    } else {
      // Fallback: create positions based on IDs around Porto Alegre
      markerPositions = ids.map((id: number) => {
        const centerLat = -30.0346;
        const centerLng = -51.2177;
        const seed = id * 123.456; // Deterministic positioning
        const offsetLat = centerLat + (Math.sin(seed) * 0.08);
        const offsetLng = centerLng + (Math.cos(seed) * 0.08);
        return [offsetLat, offsetLng] as [number, number];
      });
    }

    // Create individual markers for each school/facility
    markerPositions.forEach((position, index) => {
      const marker = L.circleMarker(position, {
        radius: 15,
        fillColor: '#ff6b35',
        color: '#ffffff',
        weight: 3,
        opacity: 1,
        fillOpacity: 0.9
      });

      const facilityName = coordinatesArray[index]?.name || `Facility ${ids[index]}`;
      marker.bindPopup(`
        <div style="font-family: sans-serif; min-width: 200px;">
          <div style="font-weight: bold; color: #1f2937; margin-bottom: 6px; font-size: 16px;">${facilityName}</div>
          <div style="font-size: 14px; color: #6b7280; margin-bottom: 4px;">Layer: ${layerName}</div>
          <div style="font-size: 14px; color: #6b7280; margin-bottom: 4px;">ID: ${ids[index]}</div>
          <div style="font-size: 12px; color: #374151;">Coordinates: ${position[0].toFixed(6)}, ${position[1].toFixed(6)}</div>
        </div>
      `);

      marker.addTo(highlightLayer);

      // Animate marker appearance
      setTimeout(() => {
        marker.openPopup();
        setTimeout(() => marker.closePopup(), 3000);
      }, index * 500);
    });

    // Create a convex hull polygon around all markers if we have multiple
    if (markerPositions.length > 2) {
      const polygon = L.polygon(markerPositions, {
        color: '#3b82f6',
        weight: 2,
        opacity: 0.8,
        fillColor: '#3b82f6',
        fillOpacity: 0.1
      });
      
      polygon.bindPopup(`
        <div style="font-family: sans-serif; max-width: 250px;">
          <div style="font-weight: bold; color: #1f2937; margin-bottom: 8px;">Risk Area</div>
          <div style="font-size: 14px; color: #6b7280;">${markerPositions.length} facilities found in this area</div>
          ${summary ? `<div style="font-size: 13px; color: #374151; margin-top: 8px; line-height: 1.4;">${summary}</div>` : ''}
        </div>
      `);
      
      polygon.addTo(highlightLayer);
    }

    // Fit map to show all markers
    if (markerPositions.length > 0) {
      const group = L.featureGroup(highlightLayer.getLayers());
      map.fitBounds(group.getBounds(), { padding: [20, 20] });
    }

    // Auto-clear highlights after 12 seconds (longer to allow viewing)
    setTimeout(() => {
      highlightLayer.clearLayers();
    }, 12000);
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