import { promises as fs } from 'fs';
import path from 'path';
import { aiChatService } from './aiChat.js';

export async function indexAllGeoJSONData() {
  const dataPath = path.join(process.cwd(), 'client/public/data');
  
  try {
    const files = await fs.readdir(dataPath);
    const geoJsonFiles = files.filter(file => file.endsWith('.geojson'));
    
    console.log(`Found ${geoJsonFiles.length} GeoJSON files to index`);
    
    let totalIndexed = 0;
    
    for (const fileName of geoJsonFiles) {
      try {
        const filePath = path.join(dataPath, fileName);
        const fileContent = await fs.readFile(filePath, 'utf-8');
        const geoData = JSON.parse(fileContent);
        
        // Extract layer name from filename
        let layerName = fileName.replace('.geojson', '');
        
        // Normalize layer names for better AI understanding
        if (layerName.includes('flood')) {
          layerName = `flood_${layerName.split('_')[1] || 'risk'}`;
        } else if (layerName.includes('landslide') || layerName.includes('deslizamento')) {
          layerName = `landslide_${layerName.split('_')[1] || 'risk'}`;
        }
        
        const count = await aiChatService.processGeoJSON(geoData, layerName);
        totalIndexed += count;
        
        console.log(`✓ Indexed ${count} features from ${fileName} as layer "${layerName}"`);
        
      } catch (fileError) {
        console.error(`Error processing ${fileName}:`, fileError);
      }
    }
    
    console.log(`🎉 Successfully indexed ${totalIndexed} total geospatial features for AI chat`);
    return totalIndexed;
    
  } catch (error) {
    console.error('Error indexing GeoJSON data:', error);
    return 0;
  }
}

// Auto-index all available GeoJSON files
export async function indexDemoLayers() {
  const demoFiles = [
    'flooding_high.geojson',
    'flooding_medium.geojson', 
    'flooding_low.geojson',
    'landslide_high.geojson',
    'landslide_medium.geojson',
    'landslide_low.geojson',
    'deslizamento_alto.geojson',
    'detailed_all_hazards_all.geojson'
  ];
  
  const dataPath = path.join(process.cwd(), 'client/public/data');
  let totalIndexed = 0;
  
  for (const fileName of demoFiles) {
    try {
      const filePath = path.join(dataPath, fileName);
      const fileContent = await fs.readFile(filePath, 'utf-8');
      const geoData = JSON.parse(fileContent);
      
      // Create layer name
      const layerName = fileName.replace('.geojson', '').replace('_', ' ');
      
      const count = await aiChatService.processGeoJSON(geoData, layerName);
      totalIndexed += count;
      
      console.log(`✓ Demo indexed ${count} features from ${fileName}`);
      
    } catch (error) {
      console.warn(`Could not index demo file ${fileName}:`, error instanceof Error ? error.message : 'Unknown error');
    }
  }
  
  return totalIndexed;
}