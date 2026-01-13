import React, { createContext, useContext, useEffect, useState } from 'react';
import { practitionerApi } from './api/practitionerApi';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [practitionerId, setPractitionerId] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // Mock user object
  const mockUser = {
    profile: {
      sub: 'demo-user',
      name: 'Demo User',
      email: 'demo@example.com',
      client_id: 'demo-ehr',
    },
    scopes: ['openid', 'profile', 'email'],
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  };

  // Function to ensure practitioner exists for the mock user
  const ensurePractitioner = async () => {
    try {
      const userId = mockUser.profile.sub;
      const userName = mockUser.profile.name;
      const userEmail = mockUser.profile.email;

      // Search for existing practitioner by identifier
      console.log('Searching for Practitioner by identifier:', userId);
      let practitioner = await practitionerApi.searchByIdentifier(userId);

      if (practitioner) {
        console.log('Practitioner found:', practitioner.id);
        setPractitionerId(practitioner.id);
        return;
      }

      // No practitioner found, create new one
      console.log('No Practitioner found, creating new one for user:', userName);
      const newPractitioner = await practitionerApi.createPractitioner(userId, userName, userEmail);

      setPractitionerId(newPractitioner.id);
      console.log('Practitioner created and stored:', newPractitioner.id);
    } catch (err) {
      console.error('Error ensuring practitioner:', err);
    }
  };

  useEffect(() => {
    // Automatically authenticate on mount
    ensurePractitioner().then(() => {
      setIsLoading(false);
    });
  }, []);

  const value = {
    user: mockUser,
    isLoading,
    isAuthenticated: true,
    practitionerId,
    login: () => {},
    logout: () => {},
    handleCallback: () => {},
    userManager: null,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

