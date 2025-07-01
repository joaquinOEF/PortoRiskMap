# Porto Alegre Risk Visualizer

## Overview

This is a web application designed to showcase climate risk insights specifically focused on flood and landslide hazards within Porto Alegre, Brazil. The application provides an interactive map interface with risk data visualization for neighborhoods and critical assets, helping users understand and assess climate-related risks in the city.

## System Architecture

### Frontend Architecture
- **Framework**: React 18 with TypeScript
- **Build Tool**: Vite for fast development and optimized production builds
- **Styling**: Tailwind CSS with Radix UI components for consistent design
- **Maps**: Leaflet for interactive mapping functionality
- **State Management**: React Context API with useReducer for application state
- **Routing**: Wouter for lightweight client-side routing
- **Data Fetching**: TanStack React Query for server state management

### Backend Architecture
- **Framework**: Express.js with TypeScript
- **Architecture Pattern**: RESTful API with modular route registration
- **Development**: Hot module replacement with Vite integration
- **Storage Interface**: Abstracted storage layer with in-memory implementation
- **Error Handling**: Centralized error middleware with structured responses

### UI Component System
- **Design System**: Custom component library built on Radix UI primitives
- **Theme**: Professional blue theme with light appearance
- **Typography**: Poppins font family for modern, clean aesthetics
- **Responsive Design**: Mobile-first approach with Tailwind breakpoints

## Key Components

### Map Visualization
- **Interactive Map**: Leaflet-based map with satellite imagery and street overlay
- **Asset Markers**: Critical infrastructure displayed with type-specific icons
- **Risk Visualization**: Color-coded markers based on flood and landslide risk levels
- **Geospatial Data**: Integration with OpenStreetMap Overpass API for real-time asset data

### Side Panel Interface
- **Tabbed Navigation**: Neighborhoods and Critical Assets tabs
- **Filter Controls**: Risk type filtering (flood/landslide) with visual indicators
- **Data Cards**: Structured information display for assets and neighborhoods
- **Real-time Updates**: Dynamic content based on map interactions

### Risk Assessment System
- **Risk Levels**: Four-tier system (very-high, high, medium, low)
- **Asset Types**: Categorized infrastructure (healthcare, financial, transportation, etc.)
- **Risk Indicators**: Color-coded visual system for quick risk assessment

## Data Flow

### Client-Side Data Management
1. **OpenStreetMap Integration**: Real-time fetching of critical assets via Overpass API
2. **State Management**: Centralized application state with Context API
3. **Risk Assignment**: Dynamic risk level assignment based on geographic and contextual factors
4. **Filter Processing**: Client-side filtering of assets and neighborhoods based on user preferences

### Backend Data Processing
1. **API Routes**: Structured endpoint registration with Express router
2. **Storage Abstraction**: Interface-based storage layer for future database integration
3. **Error Handling**: Comprehensive error middleware with request/response logging
4. **Development Tools**: Hot reload and runtime error overlay for development

## External Dependencies

### Mapping and Geospatial
- **Leaflet**: Core mapping functionality and interactive features
- **Turf.js**: Geospatial analysis and geometric operations
- **OpenStreetMap Overpass API**: Real-time critical infrastructure data

### Data Sources
- **Neon Database**: PostgreSQL-compatible database (configured but not actively used)
- **Mock Data**: Comprehensive mock datasets for neighborhoods, assets, and historical events

### UI and Styling
- **Radix UI**: Accessible, unstyled UI primitives
- **Tailwind CSS**: Utility-first CSS framework
- **Lucide React**: Consistent icon library

## Deployment Strategy

### Development Environment
- **Hot Module Replacement**: Vite-powered development server with instant updates
- **TypeScript Compilation**: Real-time type checking and error reporting
- **Database Migrations**: Drizzle Kit for schema management and migrations

### Production Build
- **Client Build**: Vite optimized build with code splitting and asset optimization
- **Server Build**: ESBuild compilation for Node.js production environment
- **Static Assets**: Efficient serving of compiled frontend assets

### Database Configuration
- **ORM**: Drizzle ORM with PostgreSQL dialect
- **Migrations**: Automated schema versioning and deployment
- **Connection**: Environment-based database URL configuration

## AI Chat System

### Implementation
- **Natural Language Queries**: Users can ask questions like "Which schools are in high flood risk zones?"
- **Vector Search**: OpenAI embeddings with in-memory similarity search for geospatial data
- **Structured Responses**: AI returns JSON actions (highlight, zoom, summarise) with feature IDs
- **Map Integration**: Automatic highlighting and visual feedback on query results
- **Real-time Indexing**: 1,022+ geospatial features indexed from GeoJSON files at startup

### Data Processing Pipeline
1. **GeoJSON Ingestion**: Processes flood and landslide risk zone files from `client/public/data`
2. **Feature Extraction**: Creates descriptive text for each polygon with area, risk level, and metadata
3. **Spatial Indexing**: Generates spatial hash keys for geographic filtering
4. **Vector Embedding**: OpenAI text embeddings for semantic similarity search
5. **Hybrid Retrieval**: Combines text search with geographic bounding box filters

### Chat Interface
- **Floating Chat Button**: Bottom-left corner of map interface
- **Contextual Responses**: AI considers current map viewport for relevant results
- **Action Execution**: Map automatically highlights or zooms based on AI responses
- **Visual Feedback**: Temporary highlighting with color changes and animations
- **Geographic Intelligence**: AI understands Porto Alegre's spatial layout for accurate directional queries (north/south/east/west)

## Changelog

```
Changelog:
- July 01, 2025. Initial setup
- July 01, 2025. Added AI chat system with OpenAI integration, vector search, and map highlighting
- July 01, 2025. Enhanced AI system with geographic intelligence for Porto Alegre directional queries
```

## User Preferences

```
Preferred communication style: Simple, everyday language.
```