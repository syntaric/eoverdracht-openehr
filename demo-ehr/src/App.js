import React from 'react';
import { AuthProvider } from './AuthProvider';
import { ServerProvider } from './ServerContext';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import CallbackPage from './pages/CallbackPage';
import PatientsPage from './pages/PatientsPage';
import PatientPage from './pages/PatientPage';
import PatientContextLaunchPage from './pages/PatientContextLaunchPage';
import './App.css';

function App() {
  return (
    <ServerProvider>
      <AuthProvider>
        <Router>
          <Routes>
            <Route path="/" element={<PatientsPage />} />
            <Route path="/callback" element={<CallbackPage />} />
            <Route path="/patients" element={<PatientsPage />} />
            <Route path="/patients/:patientId" element={<PatientPage />} />
            <Route path="/patients/:patientId/context-launch" element={<PatientContextLaunchPage />} />
          </Routes>
        </Router>
      </AuthProvider>
    </ServerProvider>
  );
}

export default App;
