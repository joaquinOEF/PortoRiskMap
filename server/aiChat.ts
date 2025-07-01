import OpenAI from "openai";
import { QdrantClient } from "@qdrant/js-client-rest";
import { geoToH3, polyfill } from "h3-js";
import * as turf from "@turf/turf";

// the newest OpenAI model is "gpt-4o" which was released May 13, 2024. do not change this unless explicitly requested by the user
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Initialize Qdrant client with in-memory storage
const qdrant = new QdrantClient({ url: "http://localhost:6333" });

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

  async initializeQdrant() {
    try {
      // Create collection if it doesn't exist
      const collections = await qdrant.getCollections();
      const collectionExists = collections.collections?.some(
        col => col.name === this.collectionName
      );

      if (!collectionExists) {
        await qdrant.createCollection(this.collectionName, {
          vectors: {
            size: 1536, // OpenAI embedding dimension
            distance: "Cosine"
          }
        });
      }
    } catch (error) {
      console.error("Error initializing Qdrant:", error);
      // For development, we'll use in-memory fallback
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

        // Generate H3 key
        const h3Key = h3.geoToH3(lat, lng, 7);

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
    
    if (layerName === "flood" || layerName === "landslide") {
      const area = turf.area(feature);
      return `${layerName} risk polygon, neighbourhood=${props.neighbourhood || 'unknown'}, ` +
             `risk_score=${props.risk_score || 'unknown'}, ` +
             `hazard=${props.hazard || props.hazard_en || 'unknown'}, ` +
             `area_m2=${Math.round(area)}, ` +
             `buildings=${props.amount_buildings || 0}, ` +
             `people_at_risk=${props.number_of_people || 0}`;
    }

    // For assets/points
    return `${props.name || 'unnamed'} ${props.amenity || props.building || 'asset'}, ` +
           `type=${layerName}, location=(${feature.geometry.coordinates[1]?.toFixed(4)}, ${feature.geometry.coordinates[0]?.toFixed(4)})`;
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

        // Prepare points for Qdrant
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

        await qdrant.upsert(this.collectionName, {
          wait: true,
          points
        });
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

      // Search for relevant features
      const searchResult = await qdrant.search(this.collectionName, {
        vector: queryEmbedding.data[0].embedding,
        limit: 10,
        with_payload: true,
        filter
      });

      // Prepare context for OpenAI
      const contextDocs = searchResult.map(result => ({
        content: result.payload?.content,
        feature_id: result.payload?.feature_id,
        layer: result.payload?.layer,
        properties: result.payload?.properties
      }));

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
      // Create polygon from bbox
      const polygon = [
        [west, south],
        [east, south], 
        [east, north],
        [west, north],
        [west, south]
      ];

      // Convert to H3 cells
      const h3Cells = h3.polyfill(polygon, 7, true);
      return h3Cells;
    } catch (error) {
      console.error("Error converting bbox to H3:", error);
      return [];
    }
  }

  private async generateResponse(userQuery: string, contextDocs: any[]): Promise<MapAction> {
    const contextText = contextDocs.map((doc, idx) => 
      `Document ${idx + 1}: ${doc.content} | id=${doc.feature_id} layer=${doc.layer}`
    ).join('\n');

    const messages = [
      {
        role: "system" as const,
        content: "You are FlowAtlas, a map copilot for Porto Alegre risk visualization. " +
                "Analyze the provided geospatial documents and respond with appropriate map actions. " +
                "Always cite feature IDs and respect the JSON schema. Focus on flood and landslide risks."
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
        return JSON.parse(choice.message.function_call.arguments);
      } else if (choice.message.content) {
        // Fallback: try to parse as JSON
        try {
          return JSON.parse(choice.message.content);
        } catch {
          return {
            action: "summarise",
            layer: "general",
            ids: [],
            summary: choice.message.content
          };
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
}

export const aiChatService = new AIChatService();