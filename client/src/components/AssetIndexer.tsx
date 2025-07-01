import React, { useEffect } from 'react';
import { Asset } from '@/types';

interface AssetIndexerProps {
  assets: Asset[];
}

const AssetIndexer: React.FC<AssetIndexerProps> = ({ assets }) => {
  useEffect(() => {
    const indexAssets = async () => {
      if (assets.length === 0) return;

      try {
        const response = await fetch('/api/chat/index-assets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ assets })
        });

        if (response.ok) {
          const result = await response.json();
          console.log('✓ Indexed assets for AI chat:', result.message);
        }
      } catch (error) {
        console.warn('Failed to index assets for AI chat:', error);
      }
    };

    // Index assets with a slight delay to ensure they're loaded
    const timer = setTimeout(indexAssets, 2000);
    return () => clearTimeout(timer);
  }, [assets]);

  return null; // This is a utility component with no UI
};

export default AssetIndexer;