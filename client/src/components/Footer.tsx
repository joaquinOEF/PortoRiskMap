import React from 'react';

const Footer: React.FC = () => {
  return (
    <footer className="bg-primary text-white py-1 text-xs px-4 flex flex-wrap justify-between items-center gap-x-4">
      <div className="font-medium">
        ⚠ Prototype — for exploration only, not for emergency or critical decisions.
      </div>
      <div>
        <span>Data source: Porto Alegre Municipal Weather Service</span>
      </div>
    </footer>
  );
};

export default Footer;
