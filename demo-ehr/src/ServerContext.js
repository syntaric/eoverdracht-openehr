import React, { createContext, useContext, useState, useEffect } from 'react';
import { config as baseConfig } from './config';

const ServerContext = createContext();

export const useServer = () => {
  const context = useContext(ServerContext);
  if (!context) {
    throw new Error('useServer must be used within ServerProvider');
  }
  return context;
};

export const ServerProvider = ({ children }) => {
  // Initialize from localStorage, default to 'sender'
  const [activeServer, setActiveServer] = useState(() => {
    const stored = localStorage.getItem('activeServer');
    return stored || 'sender';
  });

  const config = {
    ...baseConfig,
    fhirBaseURL: activeServer === 'sender' ? baseConfig.senderFhirBaseURL : baseConfig.receiverFhirBaseURL,
  };

  // Set window.__APP_CONFIG__ immediately (synchronously) before rendering
  // This ensures API calls always have access to the correct config
  window.__APP_CONFIG__ = config;

  // Persist activeServer to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem('activeServer', activeServer);
  }, [activeServer]);

  const switchToSender = () => setActiveServer('sender');
  const switchToReceiver = () => setActiveServer('receiver');

  return (
    <ServerContext.Provider value={{ activeServer, config, switchToSender, switchToReceiver }}>
      {children}
    </ServerContext.Provider>
  );
};
