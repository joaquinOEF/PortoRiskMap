import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { aiChatService } from "./aiChat.js";
import { indexDemoLayers } from "./geoDataIndexer.js";

export async function registerRoutes(app: Express): Promise<Server> {
  // Initialize AI chat service
  await aiChatService.initializeQdrant();
  
  // Index GeoJSON data for AI chat
  console.log("Indexing GeoJSON data for AI chat...");
  const indexedCount = await indexDemoLayers();
  console.log(`Indexed ${indexedCount} geospatial features for AI queries`);
  
  // Also index OpenStreetMap assets as school/hospital data
  app.post('/api/chat/index-assets', async (req, res) => {
    try {
      const { assets } = req.body;
      
      if (!assets || !Array.isArray(assets)) {
        return res.status(400).json({ error: 'Assets array is required' });
      }

      // Process assets as structured GeoJSON for better AI indexing
      const assetGeoJSON = {
        type: "FeatureCollection",
        features: assets.map((asset, index) => ({
          type: "Feature",
          properties: {
            id: asset.id || index,
            name: asset.name,
            type: asset.type,
            asset_category: asset.type === 'education' ? 'school' : 
                           asset.type === 'healthcare' ? 'hospital' : 
                           `${asset.type} facility`,
            flood_risk: asset.floodRisk,
            landslide_risk: asset.landslideRisk,
            combined_risk: asset.floodRisk === 'high' || asset.landslideRisk === 'high' ? 'high' : 'medium',
            is_school: asset.type === 'education',
            is_hospital: asset.type === 'healthcare',
            is_critical: ['education', 'healthcare', 'transportation', 'utility'].includes(asset.type),
            description: `${asset.type === 'education' ? 'School' : 
                         asset.type === 'healthcare' ? 'Hospital' : 
                         asset.type + ' facility'} named "${asset.name}" with ${asset.floodRisk} flood risk and ${asset.landslideRisk} landslide risk`
          },
          geometry: {
            type: "Point",
            coordinates: [asset.location.lng, asset.location.lat]
          }
        }))
      };

      const processedCount = await aiChatService.processGeoJSON(assetGeoJSON, 'critical_assets');
      res.json({ 
        success: true, 
        message: `Processed ${processedCount} assets for AI chat` 
      });
    } catch (error) {
      console.error('Asset indexing error:', error);
      res.status(500).json({ error: 'Failed to index assets' });
    }
  });

  // Overpass proxy. Browsers can reach overpass-api.de directly, but doing it server-side
  // lets us send a descriptive User-Agent (overpass-api.de returns 406 to UA-less requests),
  // retry transient errors, and share one cache across users instead of hammering Overpass.
  const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
  const OVERPASS_TTL = 30 * 60 * 1000; // 30 min
  const overpassCache = new Map<string, { data: any; ts: number }>();
  const overpassInflight = new Map<string, Promise<any>>();

  const runOverpass = async (query: string): Promise<any> => {
    const retryable = [429, 500, 502, 503, 504];
    let delay = 2000;
    for (let attempt = 0; attempt < 3; attempt++) {
      const resp = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'PortoRiskMap/1.0 (nbs-project@openearth.org)',
          'Accept': 'application/json',
        },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(40000),
      });
      if (resp.ok) return resp.json();
      if (retryable.includes(resp.status) && attempt < 2) {
        await new Promise(r => setTimeout(r, delay)); delay *= 2; continue;
      }
      throw new Error(`Overpass request failed: ${resp.status}`);
    }
    throw new Error('Overpass: max retries exceeded');
  };

  app.post('/api/osm/overpass', async (req, res) => {
    const query = req.body?.query;
    if (typeof query !== 'string' || !query.trim()) {
      return res.status(400).json({ error: 'query (Overpass QL) is required' });
    }
    try {
      const cached = overpassCache.get(query);
      if (cached && Date.now() - cached.ts < OVERPASS_TTL) {
        return res.json(cached.data);
      }
      if (!overpassInflight.has(query)) {
        overpassInflight.set(query, runOverpass(query).finally(() => overpassInflight.delete(query)));
      }
      const data = await overpassInflight.get(query)!;
      overpassCache.set(query, { data, ts: Date.now() });
      res.json(data);
    } catch (error) {
      console.error('Overpass proxy error:', error);
      res.status(502).json({ error: 'Failed to fetch from OpenStreetMap', elements: [] });
    }
  });

  // AI Chat Routes
  app.post('/api/chat/query', async (req, res) => {
    try {
      const { query, bbox } = req.body;
      
      if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: 'Query is required' });
      }

      const result = await aiChatService.queryFeatures(query, bbox);
      res.json(result);
    } catch (error) {
      console.error('Chat query error:', error);
      res.status(500).json({ error: 'Failed to process query' });
    }
  });

  app.post('/api/chat/index-geojson', async (req, res) => {
    try {
      const { geoJsonData, layerName } = req.body;
      
      if (!geoJsonData || !layerName) {
        return res.status(400).json({ error: 'GeoJSON data and layer name are required' });
      }

      const processedCount = await aiChatService.processGeoJSON(geoJsonData, layerName);
      res.json({ 
        success: true, 
        message: `Processed ${processedCount} features for layer: ${layerName}` 
      });
    } catch (error) {
      console.error('GeoJSON indexing error:', error);
      res.status(500).json({ error: 'Failed to index GeoJSON data' });
    }
  });

  // Health check for AI service
  app.get('/api/chat/health', async (req, res) => {
    try {
      // Simple health check
      res.json({ 
        status: 'healthy',
        openai: !!process.env.OPENAI_API_KEY,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      res.status(500).json({ 
        status: 'unhealthy', 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
    }
  });

  const httpServer = createServer(app);

  return httpServer;
}
