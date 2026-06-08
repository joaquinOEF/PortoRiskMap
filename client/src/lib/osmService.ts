import { Asset, AssetType, LatLng, RiskLevel } from '@/types';
import * as turf from '@turf/turf';

// Overpass is now called via the server proxy (/api/osm/overpass) — see server/routes.ts.

// Bounding box coordinates for Porto Alegre
const PORTO_ALEGRE_BBOX = {
  south: -30.25, // southern latitude
  west: -51.30,  // western longitude
  north: -29.95, // northern latitude
  east: -51.05,  // eastern longitude
};

// Interface for OSM element
interface OsmElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: {
    lat: number;
    lon: number;
  };
  tags: {
    [key: string]: string;
  };
}

// Maps OSM amenity tags to our AssetType
function mapOsmTypeToAssetType(tags: {[key: string]: string}): AssetType {
  if (tags.amenity === 'hospital' || tags.amenity === 'clinic' || tags.healthcare) {
    return 'healthcare';
  }
  
  if (tags.amenity === 'bank' || tags.office === 'financial') {
    return 'financial';
  }
  
  if (tags.amenity === 'bus_station' || 
      tags.public_transport === 'station' || 
      tags.railway === 'station' || 
      tags.aeroway === 'aerodrome' ||
      tags.highway === 'bus_stop') {
    return 'transportation';
  }
  
  if (tags.amenity === 'theatre' || 
      tags.amenity === 'cinema' || 
      tags.tourism === 'museum' ||
      tags.historic) {
    return 'cultural';
  }
  
  if (tags.power === 'plant' || 
      tags.power === 'substation' || 
      tags.man_made === 'water_tower' ||
      tags.man_made === 'water_works') {
    return 'utility';
  }
  
  if (tags.amenity === 'school' || 
      tags.amenity === 'university' || 
      tags.amenity === 'college') {
    return 'education';
  }
  
  return 'other';
}

// Function to get OSM node name
function getOsmName(tags: {[key: string]: string}): string {
  return tags.name || tags['name:en'] || tags['name:pt'] || 'Unnamed Asset';
}

// Function to determine the risk level based on a point and polygons
function isPointInPolygons(pointCoords: [number, number], features: any[]): boolean {
  try {
    if (!features || !Array.isArray(features) || features.length === 0) {
      return false;
    }
    
    const point = turf.point(pointCoords);
    
    for (const feature of features) {
      if (!feature || !feature.geometry) continue;
      
      if (feature.geometry.type === 'Polygon') {
        const poly = turf.polygon(feature.geometry.coordinates);
        if (turf.booleanPointInPolygon(point, poly)) {
          return true;
        }
      } 
      else if (feature.geometry.type === 'MultiPolygon') {
        for (const coords of feature.geometry.coordinates) {
          const poly = turf.polygon(coords);
          if (turf.booleanPointInPolygon(point, poly)) {
            return true;
          }
        }
      }
    }
    
    return false;
  } catch (err) {
    console.warn('Error in point-in-polygon check:', err);
    return false;
  }
}

// Determine risk level based on point in various risk zones
function determineRiskLevel(
  location: LatLng,
  highRiskFeatures: any[],
  mediumRiskFeatures: any[],
  lowRiskFeatures: any[]
): RiskLevel {
  const coords: [number, number] = [location.lng, location.lat];
  
  if (isPointInPolygons(coords, highRiskFeatures)) {
    return 'high';
  }
  
  if (isPointInPolygons(coords, mediumRiskFeatures)) {
    return 'medium';
  }
  
  if (isPointInPolygons(coords, lowRiskFeatures)) {
    return 'low';
  }
  
  return 'low';
}

let cachedAssets: Asset[] | null = null;
let cacheTimestamp = 0;
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes
let pendingRequest: Promise<Asset[]> | null = null;

const RETRYABLE_STATUSES = [429, 500, 502, 503, 504];

async function fetchWithRetry(url: string, options: RequestInit, retries = 3, delay = 3000): Promise<Response> {
  for (let attempt = 0; attempt < retries; attempt++) {
    const response = await fetch(url, options);
    if (response.ok) return response;
    if (RETRYABLE_STATUSES.includes(response.status) && attempt < retries - 1) {
      console.log(`API error (${response.status}). Retrying in ${delay / 1000}s... (attempt ${attempt + 1}/${retries})`);
      await new Promise(resolve => setTimeout(resolve, delay));
      delay *= 2;
      continue;
    }
    throw new Error(`OpenStreetMap API request failed: ${response.status}`);
  }
  throw new Error('Max retries exceeded');
}

// Fetch critical assets from OpenStreetMap
export async function fetchCriticalAssets(): Promise<Asset[]> {
  if (cachedAssets && (Date.now() - cacheTimestamp) < CACHE_TTL) {
    console.log(`Returning ${cachedAssets.length} cached assets`);
    return cachedAssets;
  }

  if (pendingRequest) {
    console.log('Waiting for existing fetch request...');
    return pendingRequest;
  }

  pendingRequest = _fetchCriticalAssetsImpl();
  try {
    const result = await pendingRequest;
    return result;
  } finally {
    pendingRequest = null;
  }
}

async function _fetchCriticalAssetsImpl(): Promise<Asset[]> {
  try {
    // Load risk zone data
    console.log('Loading GeoJSON risk zone data...');
    
    // Landslide risk data
    let landslideHighRiskZones, landslidemediumRiskZones, landslideLowRiskZones;
    // Flood risk data
    let floodHighRiskZones, floodMediumRiskZones, floodLowRiskZones;
    
    try {
      // Load landslide risk zones
      const landslideHighRiskResponse = await fetch('/data/landslide_high.geojson');
      if (!landslideHighRiskResponse.ok) {
        throw new Error(`Failed to load landslide high risk zones: ${landslideHighRiskResponse.status}`);
      }
      landslideHighRiskZones = await landslideHighRiskResponse.json();
      console.log(`Loaded ${landslideHighRiskZones.features.length} landslide high risk zones`);
      
      const landslidemediumRiskResponse = await fetch('/data/landslide_medium.geojson');
      if (!landslidemediumRiskResponse.ok) {
        throw new Error(`Failed to load landslide medium risk zones: ${landslidemediumRiskResponse.status}`);
      }
      landslidemediumRiskZones = await landslidemediumRiskResponse.json();
      console.log(`Loaded ${landslidemediumRiskZones.features.length} landslide medium risk zones`);
      
      const landslideLowRiskResponse = await fetch('/data/landslide_low.geojson');
      if (!landslideLowRiskResponse.ok) {
        throw new Error(`Failed to load landslide low risk zones: ${landslideLowRiskResponse.status}`);
      }
      landslideLowRiskZones = await landslideLowRiskResponse.json();
      console.log(`Loaded ${landslideLowRiskZones.features.length} landslide low risk zones`);

      // Load flood risk zones
      const floodHighRiskResponse = await fetch('/data/flooding_high.geojson');
      if (!floodHighRiskResponse.ok) {
        throw new Error(`Failed to load flood high risk zones: ${floodHighRiskResponse.status}`);
      }
      floodHighRiskZones = await floodHighRiskResponse.json();
      console.log(`Loaded ${floodHighRiskZones.features.length} flood high risk zones`);
      
      const floodMediumRiskResponse = await fetch('/data/flooding_medium.geojson');
      if (!floodMediumRiskResponse.ok) {
        throw new Error(`Failed to load flood medium risk zones: ${floodMediumRiskResponse.status}`);
      }
      floodMediumRiskZones = await floodMediumRiskResponse.json();
      console.log(`Loaded ${floodMediumRiskZones.features.length} flood medium risk zones`);
      
      const floodLowRiskResponse = await fetch('/data/flooding_low.geojson');
      if (!floodLowRiskResponse.ok) {
        throw new Error(`Failed to load flood low risk zones: ${floodLowRiskResponse.status}`);
      }
      floodLowRiskZones = await floodLowRiskResponse.json();
      console.log(`Loaded ${floodLowRiskZones.features.length} flood low risk zones`);
      
    } catch (error) {
      console.error('Error loading GeoJSON data:', error);
      throw error;
    }
    
    // Query to find critical facilities
    console.log('Fetching assets from OpenStreetMap...');
    const query = `
      [out:json][timeout:25];
      (
        // Healthcare
        node["amenity"="hospital"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["amenity"="hospital"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        relation["amenity"="hospital"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        node["amenity"="clinic"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["amenity"="clinic"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        // Transportation
        node["public_transport"="station"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["public_transport"="station"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        node["railway"="station"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["railway"="station"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        node["aeroway"="aerodrome"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["aeroway"="aerodrome"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        // Utilities
        node["power"="plant"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["power"="plant"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        node["power"="substation"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["power"="substation"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        node["man_made"="water_tower"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        node["man_made"="water_works"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["man_made"="water_works"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        // Education
        node["amenity"="school"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["amenity"="school"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        node["amenity"="university"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["amenity"="university"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        // Financial
        node["amenity"="bank"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["amenity"="bank"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        // Cultural
        node["tourism"="museum"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["tourism"="museum"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        
        node["amenity"="theatre"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
        way["amenity"="theatre"](${PORTO_ALEGRE_BBOX.south},${PORTO_ALEGRE_BBOX.west},${PORTO_ALEGRE_BBOX.north},${PORTO_ALEGRE_BBOX.east});
      );
      out center;
    `;
    
    // Route through the server-side Overpass proxy (descriptive User-Agent + retry + shared
    // cache). Browsers can't set User-Agent and overpass-api.de rate-limits per-IP; the proxy
    // avoids both. See server/routes.ts /api/osm/overpass.
    const response = await fetchWithRetry('/api/osm/overpass', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });

    const osmResponse = await response.json();
    const osmData = (osmResponse.elements ?? []) as OsmElement[];
    
    console.log(`Found ${osmData.length} raw elements from OpenStreetMap API`);
    
    // Process the OSM data into Asset format
    const assetsRaw: (Asset | null)[] = osmData.map((element: OsmElement, index: number) => {
      // Extract coordinates (handling both node and way/relation with center)
      let lat, lng;
      
      if (element.type === 'node') {
        lat = element.lat;
        lng = element.lon;
      } else {
        // For ways and relations, use the center point
        lat = element.center?.lat || 0;
        lng = element.center?.lon || 0;
      }
      
      // Skip elements without valid coordinates
      if (!lat || !lng) return null;
      
      const location: LatLng = { lat, lng };
      const assetType = mapOsmTypeToAssetType(element.tags);
      const name = getOsmName(element.tags);
      
      // Determine landslide risk levels based on location in risk zones
      const landslideRisk = determineRiskLevel(
        location, 
        landslideHighRiskZones.features, 
        landslidemediumRiskZones.features, 
        landslideLowRiskZones.features
      );
      
      // Determine flood risk levels based on location in flood risk zones
      const floodRisk = determineRiskLevel(
        location,
        floodHighRiskZones.features,
        floodMediumRiskZones.features,
        floodLowRiskZones.features
      );
      
      // Skip assets that aren't in high or medium risk zones for either flood or landslide
      if (landslideRisk === 'low' && floodRisk === 'low') return null;
      
      return {
        id: index + 1, // Assign unique IDs
        name,
        type: assetType,
        floodRisk,
        landslideRisk,
        location
      };
    });
    
    // Filter out nulls and sort by risk level
    const filteredAssets: Asset[] = assetsRaw.filter(Boolean) as Asset[];
    
    console.log(`Filtered down to ${filteredAssets.length} assets in high/medium risk zones`);
    
    if (filteredAssets.length === 0) {
      // No assets fell inside a high/medium risk zone. Return the real (empty) result rather
      // than fabricating risk levels — the previous Math.random() fallback corrupted the data
      // the AI chat indexes (schools/hospitals got random flood/landslide risk), which is the
      // actual cause of "wrong schools in flood zones" (ON-5750), not a vector-search bug.
      console.warn('No critical assets in high/medium risk zones.', {
        landslideHigh: landslideHighRiskZones.features.length,
        landslideMedium: landslidemediumRiskZones.features.length,
        floodHigh: floodHighRiskZones.features.length,
        floodMedium: floodMediumRiskZones.features.length,
        rawElements: osmData.length,
      });
      cachedAssets = [];
      cacheTimestamp = Date.now();
      return [];
    }

    // Sort assets by combined risk level (prioritize assets at risk from both hazards)
    filteredAssets.sort((a, b) => {
      // Calculate a risk score where:
      // - Both hazards high = 4
      // - One high, one medium = 3
      // - Both medium or one high, one low = 2
      // - One medium, one low = 1
      // - Both low = 0
      const getScore = (asset: Asset): number => {
        let score = 0;
        if (asset.landslideRisk === 'high') score += 2;
        else if (asset.landslideRisk === 'medium') score += 1;
        
        if (asset.floodRisk === 'high') score += 2;
        else if (asset.floodRisk === 'medium') score += 1;
        
        return score;
      };
      
      return getScore(b) - getScore(a);
    });
    
    cachedAssets = filteredAssets;
    cacheTimestamp = Date.now();
    return filteredAssets;
    
  } catch (error) {
    // Return an empty list on failure — never a fake "Error loading assets" asset, which
    // previously got indexed as a real critical_asset and polluted AI-chat results.
    console.error('Error in fetchCriticalAssets:', error);
    return [];
  }
}