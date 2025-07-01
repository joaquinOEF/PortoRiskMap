import OpenAI from "openai";
import { QdrantClient } from "@qdrant/js-client-rest";
import * as turf from "@turf/turf";

// the newest OpenAI model is "gpt-4o" which was released May 13, 2024. do not change this unless explicitly requested by the user
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// In-memory storage for features when Qdrant is not available
interface InMemoryFeature {
  id: string;
  vector: number[];
  payload: any;
}

let inMemoryStore: InMemoryFeature[] = [];
let useInMemory = false;

// Simple H3 alternative using grid-based spatial indexing
function simpleGeoHash(lat: number, lng: number, precision: number = 7): string {
  const latBin = Math.floor((lat + 90) * Math.pow(10, precision / 2));
  const lngBin = Math.floor((lng + 180) * Math.pow(10, precision / 2));
  return `${latBin}_${lngBin}`;
}

interface GeoFeatureDoc {
  id: string;
  content: string;
  layer: string;
  feature_id: number;
  h3_key: string;
  centroid_lat: number;
  centroid_lng: number;
  properties: any;
}

interface MapAction {
  action: "highlight" | "zoom" | "summarise";
  layer: string;
  ids: number[];
  summary?: string;
  coordinates?: Array<{lat: number, lng: number, name: string}>;
}

// Function schema for OpenAI
const mapActionSchema = {
  name: "map_action",
  description: "Tell the client which map features to show or summarise",
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["highlight", "zoom", "summarise"] },
      layer: { type: "string" },
      ids: { type: "array", items: { type: "integer" } },
      summary: { type: "string" }
    },
    required: ["action", "layer", "ids"]
  }
};

export class AIChatService {
  private collectionName = "porto_alegre_features";
  private qdrant: QdrantClient | null = null;

  async initializeQdrant() {
    try {
      // Try to initialize Qdrant client
      this.qdrant = new QdrantClient({ url: "http://localhost:6333" });
      
      // Test connection
      const collections = await this.qdrant.getCollections();
      const collectionExists = collections.collections?.some(
        (col: any) => col.name === this.collectionName
      );

      if (!collectionExists) {
        await this.qdrant.createCollection(this.collectionName, {
          vectors: {
            size: 1536, // OpenAI embedding dimension
            distance: "Cosine"
          }
        });
      }
      
      console.log("Qdrant initialized successfully");
    } catch (error) {
      console.error("Error initializing Qdrant, using in-memory storage:", error);
      this.qdrant = null;
      useInMemory = true;
    }
  }

  async processGeoJSON(geoJsonData: any, layerName: string) {
    const features = geoJsonData.features || [];
    const documents: GeoFeatureDoc[] = [];

    for (let i = 0; i < features.length; i++) {
      const feature = features[i];
      
      try {
        // Calculate centroid
        const centroid = turf.centroid(feature);
        const [lng, lat] = centroid.geometry.coordinates;

        // Generate spatial hash key
        const h3Key = simpleGeoHash(lat, lng, 7);

        // Create descriptive content
        const content = this.createFeatureDescription(feature, layerName);

        const doc: GeoFeatureDoc = {
          id: `${layerName}_${i}`,
          content,
          layer: layerName,
          feature_id: i,
          h3_key: h3Key,
          centroid_lat: lat,
          centroid_lng: lng,
          properties: feature.properties || {}
        };

        documents.push(doc);
      } catch (error) {
        console.error(`Error processing feature ${i}:`, error);
      }
    }

    // Embed and store
    await this.embedAndStore(documents);
    return documents.length;
  }

  private createFeatureDescription(feature: any, layerName: string): string {
    const props = feature.properties || {};
    const area = turf.area(feature);
    
    // Handle different GeoJSON data formats
    if (layerName.includes("flood") || layerName.includes("landslide")) {
      // For the basic flood/landslide files - handle the typo in classfication
      const riskLevel = props.classfication || props.classification || 
                       props.risk_score || layerName.split(' ')[1] || layerName.split('_')[1] || 'unknown';
      const hazardType = props.Hazard || props.hazard || props.hazard_en || 
                        (layerName.includes("flood") ? "Flooding" : "Landslide");
      const municipality = props.muncipality || props.municipality || 'Porto Alegre';
      
      // Create rich, searchable description that includes multiple search terms
      const description = `${hazardType} risk zone in ${municipality}. ` +
                         `Risk classification: ${riskLevel}. ` +
                         `Hazard type: ${hazardType}. ` +
                         `Area: ${Math.round(area)} square meters. ` +
                         `Layer: ${layerName}. ` +
                         `Neighbourhood: ${props.neighbourhood || 'unspecified'}. ` +
                         `Buildings at risk: ${props.amount_buildings || 'unknown'}. ` +
                         `People at risk: ${props.number_of_people || 'unknown'}. ` +
                         `Process: ${props.processo || 'N/A'}.`;
      
      return description;
    }
    
    // Handle asset/infrastructure data  
    if (layerName === 'critical_assets' || props.asset_category) {
      const assetName = props.name || 'Unnamed facility';
      const assetType = props.asset_category || props.type || 'facility';
      const floodRisk = props.flood_risk || 'unknown';
      const landslideRisk = props.landslide_risk || 'unknown';
      
      // Create highly searchable content with repeated key terms
      let description = '';
      
      if (props.is_school || props.type === 'education') {
        description = `SCHOOL EDUCATIONAL INSTITUTION: "${assetName}" is a school and educational facility in Porto Alegre. ` +
                     `School name: ${assetName}. Educational institution type: ${props.type}. ` +
                     `School flood risk: ${floodRisk}. School landslide risk: ${landslideRisk}. ` +
                     `This educational facility serves students and is a critical school infrastructure. ` +
                     `School location coordinates: ${feature.geometry.coordinates[1]}, ${feature.geometry.coordinates[0]}. ` +
                     `Educational institution details: ${props.description || 'School facility'}.`;
        
        console.log(`📚 Created school content: ${description.substring(0, 100)}...`);
      } else if (props.is_hospital || props.type === 'healthcare') {
        description = `HOSPITAL HEALTHCARE FACILITY: "${assetName}" is a hospital and medical facility in Porto Alegre. ` +
                     `Hospital name: ${assetName}. Healthcare institution type: ${props.type}. ` +
                     `Hospital flood risk: ${floodRisk}. Hospital landslide risk: ${landslideRisk}. ` +
                     `This medical facility provides healthcare services and is critical hospital infrastructure. ` +
                     `Hospital location coordinates: ${feature.geometry.coordinates[1]}, ${feature.geometry.coordinates[0]}. ` +
                     `Healthcare facility details: ${props.description || 'Medical facility'}.`;
      } else {
        description = `${assetType.toUpperCase()} FACILITY: "${assetName}" located in Porto Alegre. ` +
                     `Asset type: ${props.type}. Category: ${assetType}. ` +
                     `Flood risk level: ${floodRisk}. Landslide risk level: ${landslideRisk}. ` +
                     `${props.is_critical ? 'Critical infrastructure facility. ' : ''}` +
                     `Geographic coordinates: ${feature.geometry.coordinates[1]}, ${feature.geometry.coordinates[0]}. ` +
                     `Facility details: ${props.description || 'Infrastructure facility'}.`;
      }
      
      return description;
    }
    
    // For detailed hazard data with neighborhood info
    if (props.neighbourhood || props.risk_score) {
      return `detailed risk polygon, neighbourhood=${props.neighbourhood || 'unknown'}, ` +
             `risk_score=${props.risk_score || 'unknown'}, ` +
             `hazard=${props.hazard || props.hazard_en || 'unknown'}, ` +
             `area_m2=${Math.round(area)}, ` +
             `buildings=${props.amount_buildings || 0}, ` +
             `people_at_risk=${props.number_of_people || 0}`;
    }

    // For assets/points
    if (feature.geometry.type === 'Point') {
      return `${props.name || 'unnamed'} ${props.amenity || props.building || 'asset'}, ` +
             `type=${layerName}, location=(${feature.geometry.coordinates[1]?.toFixed(4)}, ${feature.geometry.coordinates[0]?.toFixed(4)})`;
    } else {
      // For polygons and other geometry types
      return `${props.name || 'unnamed'} asset, type=${layerName}, geometry=${feature.geometry.type}`;
    }
  }

  private async embedAndStore(documents: GeoFeatureDoc[]) {
    try {
      // Create embeddings in batches
      const batchSize = 50;
      for (let i = 0; i < documents.length; i += batchSize) {
        const batch = documents.slice(i, i + batchSize);
        
        const embeddings = await openai.embeddings.create({
          model: "text-embedding-3-small",
          input: batch.map(doc => doc.content)
        });

        // Prepare points for storage
        const points = batch.map((doc, idx) => ({
          id: doc.id,
          vector: embeddings.data[idx].embedding,
          payload: {
            content: doc.content,
            layer: doc.layer,
            feature_id: doc.feature_id,
            h3_key: doc.h3_key,
            centroid_lat: doc.centroid_lat,
            centroid_lng: doc.centroid_lng,
            properties: doc.properties
          }
        }));

        if (this.qdrant) {
          await this.qdrant.upsert(this.collectionName, {
            wait: true,
            points
          });
        } else {
          // Store in memory
          inMemoryStore.push(...points);
          console.log(`📝 Stored ${points.length} features in memory. Total stored: ${inMemoryStore.length}`);
        }
      }
    } catch (error) {
      console.error("Error embedding and storing documents:", error);
    }
  }

  async queryFeatures(userQuery: string, bbox?: [number, number, number, number]): Promise<MapAction> {
    try {
      // Create query embedding
      const queryEmbedding = await openai.embeddings.create({
        model: "text-embedding-3-small",
        input: userQuery
      });

      // Prepare search filter
      let filter: any = undefined;
      
      if (bbox) {
        // Convert bbox to H3 cells for filtering
        const h3Cells = this.bboxToH3Cells(bbox);
        if (h3Cells.length > 0) {
          filter = {
            must: [{
              key: "h3_key",
              match: { any: h3Cells }
            }]
          };
        }
      }

      let contextDocs: any[] = [];

      if (this.qdrant) {
        // Search using Qdrant
        const searchResult = await this.qdrant.search(this.collectionName, {
          vector: queryEmbedding.data[0].embedding,
          limit: 10,
          with_payload: true,
          filter
        });

        contextDocs = searchResult.map((result: any) => ({
          content: result.payload?.content,
          feature_id: result.payload?.feature_id,
          layer: result.payload?.layer,
          properties: result.payload?.properties
        }));
      } else {
        // Use in-memory search with simple similarity
        let searchResults = this.searchInMemory(queryEmbedding.data[0].embedding, filter);
        
        // Prioritize asset data for infrastructure queries
        const isSchoolQuery = /school|education|educational|institution|university|college|creche|escola|colégio/i.test(userQuery);
        const isHospitalQuery = /hospital|healthcare|health|medical|clinic|clinica|saúde/i.test(userQuery);
        const isAssetQuery = isSchoolQuery || isHospitalQuery || /facility|institution|building|infrastructure|asset|critical/i.test(userQuery);
        
        if (isAssetQuery) {
          // Debug: Log search result layers
          const layerCounts = searchResults.reduce((acc, r) => {
            acc[r.payload.layer] = (acc[r.payload.layer] || 0) + 1;
            return acc;
          }, {} as Record<string, number>);
          console.log(`🔍 Search results by layer:`, layerCounts);
          
          // Filter and prioritize asset documents
          let assetResults = searchResults.filter(r => r.payload.layer === 'critical_assets');
          console.log(`📍 Found ${assetResults.length} asset documents in search results`);
          
          // Further filter by specific asset type if query is specific
          if (isSchoolQuery && !isHospitalQuery) {
            assetResults = assetResults.filter(r => r.payload.properties?.is_school || r.payload.properties?.type === 'education');
            console.log(`🏫 Filtering for schools only: found ${assetResults.length} schools`);
          } else if (isHospitalQuery && !isSchoolQuery) {
            assetResults = assetResults.filter(r => r.payload.properties?.is_hospital || r.payload.properties?.type === 'healthcare');
            console.log(`🏥 Filtering for hospitals only: found ${assetResults.length} hospitals`);
          }
          
          const riskResults = searchResults.filter(r => r.payload.layer !== 'critical_assets');
          
          if (assetResults.length > 0) {
            // Prioritize asset results by putting them first
            searchResults = [...assetResults, ...riskResults.slice(0, Math.max(0, 5 - assetResults.length))];
            console.log(`🏫 Prioritized ${assetResults.length} asset documents for infrastructure query`);
          } else {
            // If no assets found, boost asset layer search
            console.log(`⚠️ No asset documents found in similarity search results. Manually searching for assets...`);
            const allAssets = inMemoryStore.filter(r => r.payload.layer === 'critical_assets');
            if (isSchoolQuery) {
              let schools = allAssets.filter(r => r.payload.properties?.is_school || r.payload.properties?.type === 'education');
              console.log(`🔍 Manual search: Found ${schools.length} schools total in store`);
              
              // Filter for high risk schools if query mentions flood/high risk
              const isHighFloodRiskQuery = /high.*flood|flood.*high|high.*risk.*flood|flood.*risk.*high/i.test(userQuery);
              if (isHighFloodRiskQuery) {
                const highRiskSchools = schools.filter(r => r.payload.properties?.flood_risk === 'high' || r.payload.properties?.combined_risk === 'high');
                console.log(`🌊 Filtered for high flood risk schools: ${highRiskSchools.length} found`);
                
                // If we need more results and user asked for a specific number, include medium risk too
                if (highRiskSchools.length < 8 && /\d+/.test(userQuery)) {
                  const mediumRiskSchools = schools.filter(r => 
                    (r.payload.properties?.flood_risk === 'medium' || r.payload.properties?.combined_risk === 'medium') &&
                    !highRiskSchools.some(h => h.payload.feature_id === r.payload.feature_id)
                  );
                  schools = [...highRiskSchools, ...mediumRiskSchools];
                  console.log(`🌊 Added ${mediumRiskSchools.length} medium flood risk schools for total: ${schools.length}`);
                } else {
                  schools = highRiskSchools;
                }
              }
              
              // Take more schools to provide comprehensive results
              if (schools.length > 0) {
                // Sort by similarity score to get most relevant first
                const schoolsWithScores = schools.map(school => ({
                  ...school,
                  score: this.cosineSimilarity(queryEmbedding.data[0].embedding, school.vector)
                })).sort((a, b) => b.score - a.score);
                
                searchResults = schoolsWithScores.slice(0, Math.min(15, schoolsWithScores.length));
                console.log(`📚 Selected ${searchResults.length} schools for response`);
              }
            }
          }
        }
        
        contextDocs = searchResults.map(result => ({
          content: result.payload?.content,
          feature_id: result.payload?.feature_id,
          layer: result.payload?.layer,
          properties: result.payload?.properties
        }));
      }

      // Debug: Log what documents were found
      console.log(`🔍 Search found ${contextDocs.length} documents for query: "${userQuery}"`);
      if (contextDocs.length > 0) {
        console.log('Sample document:', contextDocs[0]);
      }

      // Generate response using OpenAI
      const response = await this.generateResponse(userQuery, contextDocs);
      return response;

    } catch (error) {
      console.error("Error querying features:", error);
      return {
        action: "summarise",
        layer: "error",
        ids: [],
        summary: "Sorry, I encountered an error processing your request."
      };
    }
  }

  private bboxToH3Cells(bbox: [number, number, number, number]): string[] {
    const [west, south, east, north] = bbox;
    
    try {
      // Generate spatial hash keys for the bbox area
      const cellSize = 0.01; // Approximate cell size
      const cells: string[] = [];
      
      for (let lat = south; lat < north; lat += cellSize) {
        for (let lng = west; lng < east; lng += cellSize) {
          cells.push(simpleGeoHash(lat, lng, 7));
        }
      }
      
      return Array.from(new Set(cells)); // Remove duplicates
    } catch (error) {
      console.error("Error converting bbox to spatial cells:", error);
      return [];
    }
  }

  private searchInMemory(queryVector: number[], filter: any): any[] {
    // Simple cosine similarity search
    const results = inMemoryStore
      .map(item => ({
        ...item,
        score: this.cosineSimilarity(queryVector, item.vector)
      }))
      .filter(item => {
        // Apply filter if provided
        if (filter?.must?.[0]?.match?.any) {
          return filter.must[0].match.any.includes(item.payload?.h3_key);
        }
        return true;
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 50); // Increased search limit to find more relevant results

    return results;
  }

  private cosineSimilarity(a: number[], b: number[]): number {
    const dotProduct = a.reduce((sum, ai, i) => sum + ai * b[i], 0);
    const magnitudeA = Math.sqrt(a.reduce((sum, ai) => sum + ai * ai, 0));
    const magnitudeB = Math.sqrt(b.reduce((sum, bi) => sum + bi * bi, 0));
    return dotProduct / (magnitudeA * magnitudeB);
  }

  private enhanceMapActionWithCoordinates(result: MapAction, contextDocs: any[]): MapAction {
    // Extract coordinates from context documents for asset data
    const coordinates: Array<{lat: number, lng: number, name: string}> = [];
    
    contextDocs.forEach((doc, index) => {
      if (doc.layer === 'critical_assets' && doc.properties) {
        // Extract coordinates from the content or properties
        const content = doc.content || '';
        const coordMatch = content.match(/School location coordinates: ([-\d.]+), ([-\d.]+)/);
        const hospitalMatch = content.match(/Hospital location coordinates: ([-\d.]+), ([-\d.]+)/);
        
        let lat, lng, name;
        
        if (coordMatch) {
          lat = parseFloat(coordMatch[1]);
          lng = parseFloat(coordMatch[2]);
          name = doc.properties.name || `School ${index + 1}`;
        } else if (hospitalMatch) {
          lat = parseFloat(hospitalMatch[1]);
          lng = parseFloat(hospitalMatch[2]);
          name = doc.properties.name || `Hospital ${index + 1}`;
        }
        
        if (lat && lng && !isNaN(lat) && !isNaN(lng)) {
          coordinates.push({ lat, lng, name });
        }
      }
    });

    // Add coordinates to the result if we found any
    if (coordinates.length > 0) {
      return {
        ...result,
        coordinates: coordinates,
        action: coordinates.length > 1 ? "highlight" : result.action
      };
    }

    return result;
  }

  private async generateResponse(userQuery: string, contextDocs: any[]): Promise<MapAction> {
    const contextText = contextDocs.map((doc, idx) => 
      `Document ${idx + 1}: ${doc.content} | id=${doc.feature_id} layer=${doc.layer}`
    ).join('\n');

    const messages = [
      {
        role: "system" as const,
        content: "You are FlowAtlas, a precise map assistant for Porto Alegre risk analysis. " +
                "CRITICAL: Your responses must be SPECIFIC and DETAILED, never vague. " +
                "When the user asks about schools/hospitals/infrastructure: " +
                "1. Extract EXACT names from the context data " +
                "2. Include SPECIFIC coordinates and risk levels " +
                "3. Count the total number found " +
                "4. Provide DETAILED summary with facility names " +
                "EXAMPLE good response: 'Found 3 schools in high flood risk zones: Escola Tancredo Neves (high flood risk, medium landslide risk), Colégio Maria Imaculada (high flood, low landslide), and Centro Educacional São Carlos (high flood, high landslide).' " +
                "NEVER say vague things like 'I found some relevant information'. " +
                "ALWAYS include specific facility names, exact risk levels, and precise location details from the context data."
      },
      {
        role: "user" as const,
        content: `Query: ${userQuery}\n\nAvailable context:\n${contextText}`
      }
    ];

    try {
      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        messages,
        functions: [mapActionSchema],
        function_call: "auto",
        temperature: 0.1
      });

      const choice = response.choices[0];
      
      if (choice.finish_reason === "function_call" && choice.message.function_call) {
        const result = JSON.parse(choice.message.function_call.arguments);
        return this.enhanceMapActionWithCoordinates(result, contextDocs);
      } else if (choice.message.content) {
        // Fallback: try to parse as JSON
        try {
          const result = JSON.parse(choice.message.content);
          return this.enhanceMapActionWithCoordinates(result, contextDocs);
        } catch {
          const result: MapAction = {
            action: "summarise" as const,
            layer: "general",
            ids: [],
            summary: choice.message.content
          };
          return this.enhanceMapActionWithCoordinates(result, contextDocs);
        }
      }

      return {
        action: "summarise",
        layer: "general", 
        ids: [],
        summary: "I couldn't process that request. Could you rephrase it?"
      };

    } catch (error) {
      console.error("Error generating OpenAI response:", error);
      return {
        action: "summarise",
        layer: "error",
        ids: [],
        summary: "Sorry, I encountered an error generating a response."
      };
    }
  }

  async processAssetsWithRiskAnalysis(assets: any[]) {
    try {
      const documents: GeoFeatureDoc[] = [];
      
      for (let i = 0; i < assets.length; i++) {
        const asset = assets[i];
        
        const h3Key = simpleGeoHash(asset.location.lat, asset.location.lng, 7);
        
        // Enhanced content that explicitly connects assets to risk zones
        const assetTypeText = asset.type === 'education' ? 'school' : 
                             asset.type === 'healthcare' ? 'hospital' : 
                             `${asset.type} facility`;
        
        const riskAnalysis = this.createAssetRiskAnalysis(asset);
        
        const content = `${assetTypeText} named "${asset.name}" located in Porto Alegre. ` +
                       `Facility type: ${asset.type}. ` +
                       `Geographic coordinates: ${asset.location.lat}, ${asset.location.lng}. ` +
                       `${riskAnalysis}. ` +
                       `Infrastructure category: ${asset.type === 'education' ? 'educational institution' : 
                                                   asset.type === 'healthcare' ? 'medical facility' : 
                                                   asset.type} facility. ` +
                       `Risk assessment: ${asset.floodRisk} flood risk and ${asset.landslideRisk} landslide risk. ` +
                       `Critical infrastructure status: ${this.isCriticalAsset(asset.type) ? 'yes' : 'no'}.`;
        
        const doc: GeoFeatureDoc = {
          id: `asset_${asset.id}`,
          content,
          layer: "critical_assets",
          feature_id: asset.id,
          h3_key: h3Key,
          centroid_lat: asset.location.lat,
          centroid_lng: asset.location.lng,
          properties: {
            name: asset.name,
            type: asset.type,
            floodRisk: asset.floodRisk,
            landslideRisk: asset.landslideRisk,
            isSchool: asset.type === 'education',
            isHospital: asset.type === 'healthcare',
            isCritical: this.isCriticalAsset(asset.type)
          }
        };
        
        documents.push(doc);
      }
      
      await this.embedAndStore(documents);
      return documents.length;
    } catch (error) {
      console.error("Error processing assets with risk analysis:", error);
      return 0;
    }
  }

  private createAssetRiskAnalysis(asset: any): string {
    const risks = [];
    
    if (asset.floodRisk === 'high' || asset.floodRisk === 'very-high') {
      risks.push('This facility is located in a HIGH FLOOD RISK zone');
    } else if (asset.floodRisk === 'medium') {
      risks.push('This facility is in a medium flood risk area');
    } else {
      risks.push('This facility is in a low flood risk area');
    }
    
    if (asset.landslideRisk === 'high' || asset.landslideRisk === 'very-high') {
      risks.push('HIGH LANDSLIDE RISK zone');
    } else if (asset.landslideRisk === 'medium') {
      risks.push('medium landslide risk area');
    } else {
      risks.push('low landslide risk area');
    }
    
    return risks.join(' and ');
  }

  private isCriticalAsset(type: string): boolean {
    return ['education', 'healthcare', 'transportation', 'utility'].includes(type);
  }
}

export const aiChatService = new AIChatService();