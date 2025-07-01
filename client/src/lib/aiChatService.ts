interface GeoJSONIndexingService {
  indexGeoJSONData(geoJsonData: any, layerName: string): Promise<boolean>;
  checkHealth(): Promise<boolean>;
}

class AIChatIndexingService implements GeoJSONIndexingService {
  private indexed: Set<string> = new Set();

  async indexGeoJSONData(geoJsonData: any, layerName: string): Promise<boolean> {
    // Prevent duplicate indexing
    const indexKey = `${layerName}_${geoJsonData.features?.length || 0}`;
    if (this.indexed.has(indexKey)) {
      return true;
    }

    try {
      const response = await fetch('/api/chat/index-geojson', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          geoJsonData,
          layerName
        })
      });

      if (!response.ok) {
        console.error('Failed to index GeoJSON:', response.statusText);
        return false;
      }

      const result = await response.json();
      console.log('Indexed GeoJSON:', result.message);
      
      this.indexed.add(indexKey);
      return true;
    } catch (error) {
      console.error('Error indexing GeoJSON:', error);
      return false;
    }
  }

  async checkHealth(): Promise<boolean> {
    try {
      const response = await fetch('/api/chat/health');
      
      if (!response.ok) {
        return false;
      }

      const health = await response.json();
      return health.status === 'healthy' && health.openai;
    } catch (error) {
      console.error('Health check failed:', error);
      return false;
    }
  }
}

export const aiChatIndexingService = new AIChatIndexingService();