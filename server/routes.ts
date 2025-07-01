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
