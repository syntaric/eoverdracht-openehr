import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../AuthProvider';
import { useServer } from '../ServerContext';
import { patientApi } from '../api/patientApi';
import { healthcareServiceApi } from '../api/healthcareServiceApi';
import { organizationApi } from '../api/organizationApi';
import { eOverdrachtApi } from '../api/eOverdrachtApi';
import { taskShared } from '../api/taskShared';
import { openEhrApi } from '../api/openEhrApi';
import { fhirResourcesApi } from '../api/fhirResourcesApi';
import {config} from "../config";

function PatientPage() {
  const { patientId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isAuthenticated, logout, user, practitionerId } = useAuth();
  const { activeServer, switchToSender, switchToReceiver } = useServer();

  // Get BSN from query params
  const bsnParam = searchParams.get('bsn');

  const [patient, setPatient] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showEOverdrachtModal, setShowEOverdrachtModal] = useState(false);
  const [eOverdrachtStep, setEOverdrachtStep] = useState('services'); // 'services', 'organizations', 'departments', or 'confirmation'
  const [selectedServiceGroup, setSelectedServiceGroup] = useState(null);
  const [selectedOrganization, setSelectedOrganization] = useState(null);
  const [selectedDepartment, setSelectedDepartment] = useState(null);
  const [healthcareServices, setHealthcareServices] = useState([]);
  const [groupedHealthcareServices, setGroupedHealthcareServices] = useState([]);
  const [serviceFilterText, setServiceFilterText] = useState('');
  const [healthcareServicesLoading, setHealthcareServicesLoading] = useState(false);
  const [healthcareServicesError, setHealthcareServicesError] = useState(null);
  const [organizations, setOrganizations] = useState([]);
  const [organizationsLoading, setOrganizationsLoading] = useState(false);
  const [organizationsError, setOrganizationsError] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [departmentsLoading, setDepartmentsLoading] = useState(false);
  const [departmentsError, setDepartmentsError] = useState(null);
  const [taskCreating, setTaskCreating] = useState(false);
  const [taskSuccess, setTaskSuccess] = useState(false);
  const [taskError, setTaskError] = useState(null);
  const [eOverdrachtTasks, setEOverdrachtTasks] = useState([]);
  const [eOverdrachtTasksLoading, setEOverdrachtTasksLoading] = useState(true);
  const [eOverdrachtTasksError, setEOverdrachtTasksError] = useState(null);
  const [taskOrganizations, setTaskOrganizations] = useState({});
  const [expandedTaskJson, setExpandedTaskJson] = useState(null);
  const [createWorkflowTask, setCreateWorkflowTask] = useState(true);
  const [contextLaunchEndpoint, setContextLaunchEndpoint] = useState(null);
  const [workflowTaskId, setWorkflowTaskId] = useState(null);
  const [contextLaunchBSN, setContextLaunchBSN] = useState(null);
  const [compositions, setCompositions] = useState([]);
  const [compositionsLoading, setCompositionsLoading] = useState(true);
  const [compositionsError, setCompositionsError] = useState(null);
  const [missingEhrId, setMissingEhrId] = useState(false);
  const [generatingEhrId, setGeneratingEhrId] = useState(false);
  const [generatingComposition, setGeneratingComposition] = useState(false);
  const [expandedCompositions, setExpandedCompositions] = useState({});
  const [compositionDetails, setCompositionDetails] = useState({});
  const [showAdminDropdown, setShowAdminDropdown] = useState(false);

  // FHIR Resources state (for receiver side)
  const [fhirResources, setFhirResources] = useState({ consents: [] });
  const [fhirResourcesLoading, setFhirResourcesLoading] = useState(false);
  const [fhirResourcesError, setFhirResourcesError] = useState(null);
  const [expandedConsents, setExpandedConsents] = useState({});

  useEffect(() => {
    if (isAuthenticated && patientId) {
      loadPatientData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, patientId, activeServer]);

  useEffect(() => {
    if (patient && activeServer === 'sender') {
      loadCompositions();
    } else if (patient && activeServer === 'receiver') {
      loadFhirResources();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient, activeServer]);

  useEffect(() => {
    // Auto-expand all compositions when they load
    if (compositions.length > 0 && patient) {
      const newExpandedState = {};
      compositions.forEach(comp => {
        if (comp.uid && !expandedCompositions[comp.uid]) {
          newExpandedState[comp.uid] = true;
          // Fetch details if not already loaded
          if (!compositionDetails[comp.uid]) {
            const ehrId = patientApi.getEhrId(patient);
            if (ehrId) {
              openEhrApi.getComposition(ehrId, comp.uid)
                .then(fullComposition => {
                  const extractedData = openEhrApi.extractCompositionData(fullComposition);
                  setCompositionDetails(prev => ({
                    ...prev,
                    [comp.uid]: extractedData
                  }));
                })
                .catch(err => {
                  console.error('Error loading composition details:', err);
                  setCompositionDetails(prev => ({
                    ...prev,
                    [comp.uid]: { error: err.message }
                  }));
                });
            }
          }
        }
      });
      if (Object.keys(newExpandedState).length > 0) {
        setExpandedCompositions(prev => ({ ...prev, ...newExpandedState }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compositions]);

  useEffect(() => {
    if (showEOverdrachtModal) {
      loadHealthcareServices();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showEOverdrachtModal]);

  const loadPatientData = async () => {
    setLoading(true);
    setError(null);

    try {
      let patientData = null;
      const appConfig = window.__APP_CONFIG__ || { ...config, fhirBaseURL: config.senderFhirBaseURL };

      // Try to fetch patient by ID first
      try {
        const response = await fetch(`${appConfig.fhirBaseURL}/Patient/${patientId}`, {
          method: 'GET',
          headers: {
            'Accept': 'application/fhir+json',
            'Content-Type': 'application/fhir+json',
            'Cache-Control': 'no-cache',
          },
        });

        if (response.ok) {
          patientData = await response.json();
        } else if (response.status === 404 && bsnParam) {
          // Patient not found by ID, try searching by BSN if provided
          console.log(`Patient ${patientId} not found, searching by BSN: ${bsnParam}`);
          const patients = await patientApi.searchByBSN(bsnParam);

          if (patients && patients.length > 0) {
            patientData = patients[0];
            // Replace the URL with the correct patient ID
            const correctPatientId = patientData.id;
            navigate(`/patients/${correctPatientId}?bsn=${bsnParam}`, { replace: true });
          } else {
            throw new Error(`Patient not found with BSN: ${bsnParam}`);
          }
        } else {
          throw new Error(`Failed to fetch patient: ${response.statusText}`);
        }
      } catch (fetchError) {
        // If fetch by ID fails and we have a BSN, try searching by BSN
        if (bsnParam) {
          console.log(`Error fetching patient ${patientId}, trying BSN search: ${bsnParam}`, fetchError);
          const patients = await patientApi.searchByBSN(bsnParam);

          if (patients && patients.length > 0) {
            patientData = patients[0];
            // Replace the URL with the correct patient ID
            const correctPatientId = patientData.id;
            navigate(`/patients/${correctPatientId}?bsn=${bsnParam}`, { replace: true });
          } else {
            throw new Error(`Patient not found with BSN: ${bsnParam}`);
          }
        } else {
          throw fetchError;
        }
      }

      if (patientData) {
        setPatient(patientData);
        // Load eOverdracht tasks with the correct patient ID
        loadEOverdrachtTasks(patientData.id);
      } else {
        throw new Error('Failed to load patient data');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadEOverdrachtTasks = async (patientId) => {
    setEOverdrachtTasksLoading(true);
    setEOverdrachtTasksError(null);
    try {
      const tasks = await eOverdrachtApi.getEOverdrachtTasks(patientId);
      setEOverdrachtTasks(tasks);

      // Load organization details for each task
      const orgMap = {};
      for (const task of tasks) {
        if (task.owner?.reference) {
          try {
            // Extract organization ID from reference (format: Organization/id or full URL)
            const ref = task.owner.reference;
            const orgId = ref.includes('/') ? ref.split('/').pop() : ref;

            // Fetch organization details
            let org = await organizationApi.getById(orgId);
            if (org) {
              // Traverse up the partOf hierarchy to find the root organization
              let rootOrg = org;
              const visited = new Set(); // Prevent infinite loops

              while (rootOrg.partOf && rootOrg.partOf.reference) {
                const parentRef = rootOrg.partOf.reference;
                const parentId = parentRef.includes('/') ? parentRef.split('/').pop() : parentRef;

                // Check for circular references
                if (visited.has(parentId)) {
                  console.warn('Circular partOf reference detected for organization:', parentId);
                  break;
                }
                visited.add(parentId);

                try {
                  const parentOrg = await organizationApi.getById(parentId);
                  if (parentOrg) {
                    rootOrg = parentOrg;
                  } else {
                    break;
                  }
                } catch (err) {
                  console.warn('Failed to load parent organization:', parentId, err);
                  break;
                }
              }

              // Store the root organization
              orgMap[orgId] = rootOrg;
            }
          } catch (err) {
            console.warn('Failed to load organization for task:', task.id, err);
          }
        }
      }
      setTaskOrganizations(orgMap);
    } catch (err) {
      setEOverdrachtTasksError(err.message);
    } finally {
      setEOverdrachtTasksLoading(false);
    }
  };

  const loadFhirResources = async () => {
    setFhirResourcesLoading(true);
    setFhirResourcesError(null);
    try {
      const bsn = patientApi.getByBSN(patient);

      if (bsn) {
        // Search by BSN for better cross-server compatibility
        const consents = await fhirResourcesApi.searchConsentByBSN(bsn);
        setFhirResources({ consents });
      } else {
        // Fallback to patient ID
        const resources = await fhirResourcesApi.getPatientResources(patient.id);
        setFhirResources(resources);
      }
    } catch (err) {
      console.error('Error loading FHIR resources:', err);
      setFhirResourcesError(err.message);
    } finally {
      setFhirResourcesLoading(false);
    }
  };

  const loadCompositions = async () => {
    setCompositionsLoading(true);
    setCompositionsError(null);
    setMissingEhrId(false);
    try {
      // Extract EHR ID from patient identifiers
      const ehrId = patientApi.getEhrId(patient);

      if (!ehrId) {
        // Patient doesn't have an EHR ID - set warning
        setCompositionsError('Patient does not have an EHR ID (identifier with system="ehrid"). Cannot load compositions.');
        setCompositions([]);
        setMissingEhrId(true);
        return;
      }

      // Fetch compositions using the EHR ID
      const compositionData = await openEhrApi.getCompositionsByEhrId(ehrId);
      setCompositions(compositionData);
    } catch (err) {
      console.error('Error loading compositions:', err);
      setCompositionsError(err.message);
      setMissingEhrId(false);
    } finally {
      setCompositionsLoading(false);
    }
  };

  const generateEhrId = async () => {
    setGeneratingEhrId(true);
    setCompositionsError(null);
    try {
      // Create a new EHR in EHRbase
      const response = await fetch(`${require('../config').config.openEhrBaseURL}/ehrbase/rest/openehr/v1/ehr`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Failed to create EHR: ${response.status} ${response.statusText} - ${text}`);
      }

      // Extract EHR ID from ETag header
      const etag = response.headers.get('ETag');
      if (!etag) {
        throw new Error('ETag header not found in response');
      }

      // Remove quotes from ETag if present
      const ehrId = etag.replace(/"/g, '');

      // Update patient with the new EHR ID identifier
      const updatedPatient = { ...patient };
      if (!updatedPatient.identifier) {
        updatedPatient.identifier = [];
      }

      // Add the new EHR ID identifier
      updatedPatient.identifier.push({
        system: 'ehrid',
        value: ehrId
      });

      // Update the patient resource in FHIR
      const updateResponse = await fetch(`${require('../config').config.senderFhirBaseURL}/Patient/${patientId}`, {
        method: 'PUT',
        headers: {
          'Accept': 'application/fhir+json',
          'Content-Type': 'application/fhir+json',
        },
        body: JSON.stringify(updatedPatient),
      });

      if (!updateResponse.ok) {
        const text = await updateResponse.text();
        throw new Error(`Failed to update patient: ${updateResponse.status} ${updateResponse.statusText} - ${text}`);
      }

      // Reload patient data and compositions
      await loadPatientData();
    } catch (err) {
      console.error('Error generating EHR ID:', err);
      setCompositionsError(`Failed to generate EHR ID: ${err.message}`);
    } finally {
      setGeneratingEhrId(false);
    }
  };

  const generateComposition = async () => {
    setGeneratingComposition(true);
    setCompositionsError(null);
    try {
      // Get EHR ID from patient
      const ehrId = patientApi.getEhrId(patient);
      if (!ehrId) {
        throw new Error('Patient does not have an EHR ID');
      }

      // Step 1: Check if template exists
      const templateCheckResponse = await fetch(`${config.openEhrBaseURL}/ehrbase/rest/openehr/v1/definition/template/adl1.4/ACP-DUTCH-2020`, {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      // Step 2: If template doesn't exist (404), upload it
      if (!templateCheckResponse.ok && templateCheckResponse.status === 404) {
        console.log('Template not found, uploading template...');

        // Fetch the template OPT file
        const templateFileResponse = await fetch('/openfhir/ACP-DUTCH-2020.opt');
        if (!templateFileResponse.ok) {
          throw new Error('Failed to load template file from /openfhir/ACP-DUTCH-2020.opt');
        }

        const templateContent = await templateFileResponse.text();

        // Upload template to EHRbase
        const uploadResponse = await fetch(`${config.openEhrBaseURL}/ehrbase/rest/openehr/v1/definition/template/adl1.4`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/xml',
            'Accept': 'application/json',
          },
          body: templateContent,
        });

        if (!uploadResponse.ok) {
          const text = await uploadResponse.text();
          throw new Error(`Failed to upload template: ${uploadResponse.status} ${uploadResponse.statusText} - ${text}`);
        }

        console.log('Template uploaded successfully');
      } else if (!templateCheckResponse.ok) {
        // Some other error occurred
        const text = await templateCheckResponse.text();
        throw new Error(`Failed to check template: ${templateCheckResponse.status} ${templateCheckResponse.statusText} - ${text}`);
      }

      // Step 3: Get example composition template
      const exampleResponse = await fetch('http://localhost:8081/ehrbase/rest/openehr/v1/definition/template/adl1.4/ACP-DUTCH-2020/example', {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      if (!exampleResponse.ok) {
        const text = await exampleResponse.text();
        throw new Error(`Failed to get example template: ${exampleResponse.status} ${exampleResponse.statusText} - ${text}`);
      }

      const exampleComposition = await exampleResponse.json();

      // Step 4: Create composition in EHRbase
      const createResponse = await fetch(`${config.openEhrBaseURL}/ehrbase/rest/openehr/v1/ehr/${ehrId}/composition`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify(exampleComposition),
      });

      if (!createResponse.ok) {
        const text = await createResponse.text();
        throw new Error(`Failed to create composition: ${createResponse.status} ${createResponse.statusText} - ${text}`);
      }

      // Reload compositions
      await loadCompositions();
    } catch (err) {
      console.error('Error generating composition:', err);
      setCompositionsError(`Failed to generate composition: ${err.message}`);
    } finally {
      setGeneratingComposition(false);
    }
  };

  const renderHeaderButtons = () => (
    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
      <div style={{ position: 'relative' }}>
        <button
          onClick={() => setShowAdminDropdown(!showAdminDropdown)}
          className="button button-secondary"
          style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
        >
          Admin
          <span style={{ fontSize: '10px' }}>{showAdminDropdown ? '▲' : '▼'}</span>
        </button>
        {showAdminDropdown && (
          <>
            <div
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 999
              }}
              onClick={() => setShowAdminDropdown(false)}
            />
            <div
              style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: '4px',
                backgroundColor: 'white',
                border: '1px solid #e5e7eb',
                borderRadius: '4px',
                boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
                minWidth: '160px',
                zIndex: 1000,
                overflow: 'hidden'
              }}
            >
              <a
                href="http://localhost:9084/mcsdadmin"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'block',
                  padding: '8px 12px',
                  color: '#1f2937',
                  textDecoration: 'none',
                  fontSize: '13px',
                  transition: 'background-color 0.15s'
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f9fafb'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'white'}
                onClick={() => setShowAdminDropdown(false)}
              >
                mCSD Admin
              </a>
            </div>
          </>
        )}
      </div>
      <button onClick={logout} className="button button-secondary">
        Logout
      </button>
    </div>
  );

  const toggleCompositionExpand = async (compositionUid) => {
    const isExpanded = expandedCompositions[compositionUid];

    if (isExpanded) {
      // Collapse
      setExpandedCompositions(prev => ({ ...prev, [compositionUid]: false }));
    } else {
      // Expand - fetch details if not already loaded
      setExpandedCompositions(prev => ({ ...prev, [compositionUid]: true }));

      if (!compositionDetails[compositionUid]) {
        try {
          const ehrId = patientApi.getEhrId(patient);
          if (!ehrId) {
            throw new Error('Patient does not have an EHR ID');
          }

          const fullComposition = await openEhrApi.getComposition(ehrId, compositionUid);
          const extractedData = openEhrApi.extractCompositionData(fullComposition);

          setCompositionDetails(prev => ({
            ...prev,
            [compositionUid]: extractedData
          }));
        } catch (err) {
          console.error('Error loading composition details:', err);
          setCompositionDetails(prev => ({
            ...prev,
            [compositionUid]: { error: err.message }
          }));
        }
      }
    }
  };

  const loadOrganizationsForServiceGroup = async (serviceGroup) => {
    setOrganizationsLoading(true);
    setOrganizationsError(null);
    try {
      // Extract organization IDs from providedBy references
      const orgIds = healthcareServiceApi.getOrganizationIds(serviceGroup.services);
      if (orgIds.length === 0) {
        setOrganizations([]);
        return;
      }
      // Fetch organizations by IDs
      const orgs = await organizationApi.getByIds(orgIds);

      // Traverse to root organizations (with URA and no partOf)
      const rootOrgMap = new Map();
      for (const org of orgs) {
        try {
          let currentOrg = org;
          const visited = new Set([currentOrg.id]); // Prevent infinite loops

          // Traverse up the partOf hierarchy until we find a root organization
          while (currentOrg) {
            const hasURA = organizationApi.getURA(currentOrg);
            const hasPartOf = currentOrg.partOf && currentOrg.partOf.reference;

            // Check if this is a root organization (has URA and no partOf)
            if (hasURA && !hasPartOf) {
              rootOrgMap.set(currentOrg.id, currentOrg);
              break;
            }

            // If has partOf, traverse up
            if (hasPartOf) {
              const parentRef = currentOrg.partOf.reference;
              const parentId = parentRef.includes('/') ? parentRef.split('/').pop() : parentRef;

              // Check for circular references
              if (visited.has(parentId)) {
                console.warn('Circular partOf reference detected for organization:', parentId);
                break;
              }
              visited.add(parentId);

              try {
                const parentOrg = await organizationApi.getById(parentId);
                if (parentOrg) {
                  currentOrg = parentOrg;
                } else {
                  break;
                }
              } catch (err) {
                console.warn('Failed to load parent organization:', parentId, err);
                break;
              }
            } else {
              // Has no partOf but also no URA - stop here
              break;
            }
          }
        } catch (err) {
          console.warn('Failed to traverse organization hierarchy:', org.id, err);
        }
      }

      // Set deduplicated root organizations
      setOrganizations(Array.from(rootOrgMap.values()));
    } catch (err) {
      setOrganizationsError(err.message);
    } finally {
      setOrganizationsLoading(false);
    }
  };

  const loadDepartments = async (organizationId) => {
    setDepartmentsLoading(true);
    setDepartmentsError(null);
    try {
      const deps = await organizationApi.getSubOrganizations(organizationId);
      setDepartments(deps);
    } catch (err) {
      setDepartmentsError(err.message);
    } finally {
      setDepartmentsLoading(false);
    }
  };

  const handleServiceSelect = async (group) => {
    setSelectedServiceGroup(group);
    setEOverdrachtStep('organizations');
    await loadOrganizationsForServiceGroup(group);
  };

  const handleOrganizationSelect = async (org) => {
    setSelectedOrganization(org);

    // Load departments first
    setDepartmentsLoading(true);
    setDepartmentsError(null);
    try {
      const deps = await organizationApi.getSubOrganizations(org.id);
      setDepartments(deps);

      // If no departments, skip to confirmation and use organization as department
      if (deps.length === 0) {
        setSelectedDepartment(org);
        setEOverdrachtStep('confirmation');
        setTaskError(null);
        setTaskSuccess(false);
        setCreateWorkflowTask(true);
      } else {
        // Has departments, go to department selection
        setEOverdrachtStep('departments');
      }
    } catch (err) {
      setDepartmentsError(err.message);
      // On error, still go to departments step to show error
      setEOverdrachtStep('departments');
    } finally {
      setDepartmentsLoading(false);
    }
  };

  const handleCloseModal = () => {
    setShowEOverdrachtModal(false);
    // Reset state when modal closes
    setTimeout(() => {
      setEOverdrachtStep('services');
      setSelectedServiceGroup(null);
      setSelectedOrganization(null);
      setSelectedDepartment(null);
      setServiceFilterText('');
      setOrganizations([]);
      setOrganizationsError(null);
      setDepartments([]);
      setDepartmentsError(null);
      setTaskError(null);
      setTaskSuccess(false);
      setCreateWorkflowTask(true);
      setContextLaunchEndpoint(null);
      setWorkflowTaskId(null);
      setContextLaunchBSN(null);
    }, 300); // Delay to allow modal animation to complete
  };

  const handleBackToServices = () => {
    setEOverdrachtStep('services');
    setSelectedServiceGroup(null);
    setSelectedOrganization(null);
    setOrganizations([]);
    setOrganizationsError(null);
    setDepartments([]);
    setDepartmentsError(null);
  };

  const handleBackToOrganizations = () => {
    setEOverdrachtStep('organizations');
    setSelectedOrganization(null);
    setDepartments([]);
    setDepartmentsError(null);
    setTaskError(null);
    setTaskSuccess(false);
    setCreateWorkflowTask(true);
  };

  const handleDepartmentSelect = (department) => {
    setSelectedDepartment(department);
    setEOverdrachtStep('confirmation');
    setTaskError(null);
    setTaskSuccess(false);
    setCreateWorkflowTask(true);
  };

  const handleBackToDepartments = () => {
    // If no departments, go back to organizations instead
    if (departments.length === 0) {
      setEOverdrachtStep('organizations');
      setSelectedOrganization(null);
    } else {
      setEOverdrachtStep('departments');
    }
    setSelectedDepartment(null);
    setTaskError(null);
    setTaskSuccess(false);
    setCreateWorkflowTask(true);
  };

  const handleConfirmTask = async () => {
    setTaskCreating(true);
    setTaskError(null);
    setTaskSuccess(false);

    try {
      // Get practitioner ID from auth context
      if (!practitionerId) {
        throw new Error('Practitioner ID not found. Please log out and log back in.');
      }

      // Get user information for display
      const userName = user?.profile?.name || user?.profile?.email || 'Unknown User';

      await handleConfirmEOverdracht(userName);

      setTaskSuccess(true);

      // Reload tasks list
      loadEOverdrachtTasks(patientId);

      // Show success message for 2 seconds, then close modal
      setTimeout(() => {
        handleCloseModal();
      }, 2000);
    } catch (err) {
      console.error('Error creating Task:', err);
      setTaskError(err.message);
    } finally {
      setTaskCreating(false);
    }
  };

  const handleConfirmEOverdracht = async (userName) => {
    // Step 1: Check if patient has at least one composition
    if (!compositions || compositions.length === 0) {
      throw new Error(
          'No compositions found for this patient. ' +
          'Please create a composition before initiating eOverdracht.'
      );
    }

    // Use the most recent composition (first in the list)
    const compositionId = compositions[0].uid;
    console.log('Using composition:', compositionId);

    // Step 2: Extract BSN from patient
    const patientBsn = patientApi.getByBSN(patient);
    if (!patientBsn) {
      throw new Error(
          'Patient does not have a BSN identifier. ' +
          'BSN is required for eOverdracht.'
      );
    }
    console.log('Using patient BSN:', patientBsn);

    // Step 3: Check if organization supports eOverdracht server capabilities
    console.log('Checking for eOverdracht notification capabilities...');
    const notificationEndpoint = await organizationApi.getEndpoint(
        selectedDepartment.id, "eOverdracht-notification"
    );

    if (!notificationEndpoint) {
      throw new Error(
          'The selected organization does not support eOverdracht. ' +
          'No endpoint with eOverdracht-notification found.'
      );
    }
    console.log('Found eOverdracht-notification endpoint:', notificationEndpoint.address);

    // Step 4: Create eOverdracht Task with BSN identifier and composition reference
    console.log('Creating eOverdracht Task...');
    const createdTask = await eOverdrachtApi.createEOverdrachtTask(
        patientBsn,
        patient.id,
        patientName,
        practitionerId,
        userName,
        selectedDepartment.id,
        organizationApi.formatName(selectedDepartment),
        compositionId
    );
    console.log('Created Task:', createdTask);

    console.log('Sending notification to receiving party...');

    try {
      await eOverdrachtApi.notifyReceivingParty(createdTask, notificationEndpoint);
      console.log('Notification sent successfully');
    } catch (notifyErr) {
      // Notification failed - delete task and fail
      console.error('Failed to notify receiving party:', notifyErr);
      await taskShared.deleteTask(createdTask.id);
      throw new Error(`Failed to notify receiving party: ${notifyErr.message}`);
    }
  }

  const loadHealthcareServices = async () => {
    setHealthcareServicesLoading(true);
    setHealthcareServicesError(null);
    try {
      const services = await healthcareServiceApi.list();
      setHealthcareServices(services);
      // Group services by name
      const grouped = healthcareServiceApi.groupByName(services);
      setGroupedHealthcareServices(grouped);
    } catch (err) {
      setHealthcareServicesError(err.message);
    } finally {
      setHealthcareServicesLoading(false);
    }
  };

  const formatDate = (dateString) => {
    if (!dateString) return '-';
    try {
      return new Date(dateString).toLocaleDateString('nl-NL');
    } catch {
      return dateString;
    }
  };

  const getGenderIcon = (gender) => {
    switch (gender?.toLowerCase()) {
      case 'male': return '♂️';
      case 'female': return '♀️';
      default: return '⚪';
    }
  };

  const calculateAge = (birthDate) => {
    if (!birthDate) return '-';
    try {
      const today = new Date();
      const birth = new Date(birthDate);
      const age = Math.floor((today - birth) / (365.25 * 24 * 60 * 60 * 1000));
      return age;
    } catch {
      return '-';
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="app-container">
        <div className="loading">Please log in to view patient details.</div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="app-container">
        <header className="header">
          <div className="header-content">
            <div>
              <h1>🏥 Demo EHR - Patient Details</h1>
              <div className="header-subtitle">Loading patient information...</div>
            </div>
            {renderHeaderButtons()}
          </div>
        </header>
        <main className="main-content">
          <div className="loading-container">
            <div className="spinner"></div>
            <p>Loading patient data...</p>
          </div>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="app-container">
        <header className="header">
          <div className="header-content">
            <div>
              <h1>🏥 Demo EHR - Patient Details</h1>
              <div className="header-subtitle">Error loading patient</div>
            </div>
            {renderHeaderButtons()}
          </div>
        </header>
        <main className="main-content">
          <div className="error-container">
            <div className="error-message">
              <strong>Error loading patient</strong>
              <p>{error}</p>
              <button onClick={() => navigate('/patients')} className="button" style={{ marginTop: '15px' }}>
                ← Back to Patients
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!patient) {
    return (
      <div className="app-container">
        <header className="header">
          <div className="header-content">
            <div>
              <h1>🏥 Demo EHR - Patient Details</h1>
              <div className="header-subtitle">Patient not found</div>
            </div>
            {renderHeaderButtons()}
          </div>
        </header>
        <main className="main-content">
          <div className="error-container">
            <div className="error-message">
              <strong>Patient not found</strong>
              <p>The patient with ID "{patientId}" could not be found.</p>
              <button onClick={() => navigate('/patients')} className="button" style={{ marginTop: '15px' }}>
                ← Back to Patients
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const patientName = patientApi.formatName(patient);
  const patientBSN = patientApi.getByBSN(patient);
  const patientGender = patientApi.formatGender(patient);
  const patientBirthDate = patientApi.formatBirthDate(patient);
  const patientAge = calculateAge(patientBirthDate);

  return (
    <div className="app-container">
      <div className="powered-by">
        <span>Powered by</span>
        <div className="powered-by-logos">
          <a href="https://fire.ly" target="_blank" rel="noopener noreferrer">
            <img
              src="/firely.svg"
              alt="Firely"
              className="powered-logo"
            />
          </a>
          {activeServer === 'sender' ? (
            <a href="https://ehrbase.org" target="_blank" rel="noopener noreferrer">
              <img
                src="https://github.com/ehrbase/ehrbase/raw/develop/ehrbase.png"
                alt="EHRbase"
                className="powered-logo"
              />
            </a>
          ) : (
            <a href="https://open-fhir.com" target="_blank" rel="noopener noreferrer">
              <img
                src="https://open-fhir.com/images/openFIHR-logo-color-dark-horizontal-1.svg"
                alt="OpenFHIR"
                className="powered-logo"
              />
            </a>
          )}
        </div>
        <div style={{
          marginLeft: 'auto',
          display: 'flex',
          gap: '12px',
          alignItems: 'center'
        }}>
          <h1 style={{
            margin: 0,
            fontSize: '18px',
            fontWeight: 'bold',
            color: '#1f2937',
            textTransform: 'uppercase',
            letterSpacing: '0.5px'
          }}>
            {activeServer === 'sender' ? '📤 Sender EHR' : '📥 Receiver EHR'}
          </h1>
          {activeServer === 'sender' ? (
            <button
              onClick={() => {
                switchToReceiver();
                window.location.reload();
              }}
              className="button"
              style={{
                fontSize: '12px',
                padding: '6px 12px',
                backgroundColor: '#fff',
                color: '#2563eb',
                border: '1px solid #2563eb'
              }}
            >
              Switch to Receiver Demo EHR
            </button>
          ) : (
            <button
              onClick={() => {
                switchToSender();
                window.location.reload();
              }}
              className="button"
              style={{
                fontSize: '12px',
                padding: '6px 12px',
                backgroundColor: '#fff',
                color: '#2563eb',
                border: '1px solid #2563eb'
              }}
            >
              Switch to Sender Demo EHR
            </button>
          )}
        </div>
      </div>
      <header className="header">
        <div className="header-content">
          <div>
            <h1>🏥 Demo EHR - Patient Details</h1>
            <div className="header-subtitle">{patientName}</div>
          </div>
          {renderHeaderButtons()}
        </div>
      </header>

      <main className="main-content">
        <div style={{ marginBottom: '20px' }}>
          <button onClick={() => navigate('/patients')} className="button button-secondary">
            ← Back to Patients
          </button>
        </div>

        <div className="patient-split-layout">
          {/* Left side - Patient Details */}
          <div className="patient-details-section">
            <div className="card">
              <h2 style={{ marginTop: 0 }}>Patient Information</h2>

              <div className="patient-detail-grid">
                <div className="patient-detail-item">
                  <div className="patient-detail-label">Name</div>
                  <div className="patient-detail-value">{patientName}</div>
                </div>

                <div className="patient-detail-item">
                  <div className="patient-detail-label">BSN</div>
                  <div className="patient-detail-value">
                    {patientBSN ? (
                      <span className="bsn-badge">{patientBSN}</span>
                    ) : (
                      <span className="text-muted">-</span>
                    )}
                  </div>
                </div>

                <div className="patient-detail-item">
                  <div className="patient-detail-label">Gender</div>
                  <div className="patient-detail-value">
                    <span className="gender-badge">
                      {getGenderIcon(patientGender)} {patientGender}
                    </span>
                  </div>
                </div>

                <div className="patient-detail-item">
                  <div className="patient-detail-label">Birth Date</div>
                  <div className="patient-detail-value">{formatDate(patientBirthDate)}</div>
                </div>

                <div className="patient-detail-item">
                  <div className="patient-detail-label">Age</div>
                  <div className="patient-detail-value">{patientAge} years</div>
                </div>
              </div>

              {patient.address && patient.address.length > 0 && (
                <>
                  <h3 style={{ marginTop: '30px', marginBottom: '15px' }}>Address</h3>
                  {patient.address.map((addr, idx) => (
                    <div key={idx} className="patient-detail-grid">
                      {addr.line && (
                        <div className="patient-detail-item">
                          <div className="patient-detail-label">Street</div>
                          <div className="patient-detail-value">{addr.line.join(', ')}</div>
                        </div>
                      )}
                      {addr.city && (
                        <div className="patient-detail-item">
                          <div className="patient-detail-label">City</div>
                          <div className="patient-detail-value">{addr.city}</div>
                        </div>
                      )}
                      {addr.postalCode && (
                        <div className="patient-detail-item">
                          <div className="patient-detail-label">Postal Code</div>
                          <div className="patient-detail-value">{addr.postalCode}</div>
                        </div>
                      )}
                      {addr.country && (
                        <div className="patient-detail-item">
                          <div className="patient-detail-label">Country</div>
                          <div className="patient-detail-value">{addr.country}</div>
                        </div>
                      )}
                    </div>
                  ))}
                </>
              )}

              {patient.telecom && patient.telecom.length > 0 && (
                <>
                  <h3 style={{ marginTop: '30px', marginBottom: '15px' }}>Contact</h3>
                  <div className="patient-detail-grid">
                    {patient.telecom.map((contact, idx) => (
                      <div key={idx} className="patient-detail-item">
                        <div className="patient-detail-label">{contact.system || 'Contact'}</div>
                        <div className="patient-detail-value">{contact.value}</div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* eOverdracht Tasks Card - Only visible on sender side */}
            {activeServer === 'sender' && (
            <div className="card" style={{ marginTop: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <h2 style={{ marginTop: 0, marginBottom: 0 }}>📋 eOverdracht Tasks</h2>
                <button onClick={() => { setShowEOverdrachtModal(true); }} className="button" style={{ fontSize: '14px', padding: '8px 16px' }}>
                  eOverdracht
                </button>
              </div>
              <p style={{ color: '#666', fontSize: '14px', marginBottom: '15px' }}>
                Care handover tasks for this patient
              </p>

              {eOverdrachtTasksLoading ? (
                <div className="loading-container" style={{ padding: '30px' }}>
                  <div className="spinner"></div>
                  <p>Loading eOverdracht tasks...</p>
                </div>
              ) : eOverdrachtTasksError ? (
                <div className="error-message">
                  <strong>Error loading eOverdracht tasks</strong>
                  <p>{eOverdrachtTasksError}</p>
                </div>
              ) : eOverdrachtTasks.length === 0 ? (
                <div className="empty-state" style={{ padding: '30px' }}>
                  <p>No eOverdracht tasks found</p>
                </div>
              ) : (
                <div className="care-network-list">
                  {eOverdrachtTasks.map((task, idx) => {
                    // Extract organization ID from task owner reference
                    const orgRef = task.owner?.reference;
                    const orgId = orgRef ? (orgRef.includes('/') ? orgRef.split('/').pop() : orgRef) : null;
                    const organization = orgId ? taskOrganizations[orgId] : null;

                    return (
                      <div key={task.id || idx} className="care-network-item">
                        <div className="care-network-item-header">
                          <span className="care-network-org-name">
                            {task.owner?.display || 'Unknown Organization'}
                          </span>
                          <span className={`status-badge ${task.status === 'in-progress' ? 'status-active' : task.status === 'completed' ? 'status-inactive' : ''}`}>
                            {task.status || 'unknown'}
                          </span>
                        </div>

                        {/* Organization Details */}
                        {organization && (
                          <div style={{ marginTop: '10px', fontSize: '13px', color: '#666' }}>
                            {organizationApi.getURA(organization) && (
                              <div style={{ marginBottom: '5px' }}>
                                <strong>URA:</strong> {organizationApi.getURA(organization)}
                              </div>
                            )}
                            {organizationApi.formatAddress(organization) !== '-' && (
                              <div style={{ marginBottom: '5px' }}>
                                <strong>Address:</strong> {organizationApi.formatAddress(organization)}
                              </div>
                            )}
                            {organizationApi.formatType(organization) !== '-' && (
                              <div style={{ marginBottom: '5px' }}>
                                <strong>Type:</strong> {organizationApi.formatType(organization)}
                              </div>
                            )}
                            {organizationApi.formatTelecomString(organization) !== '-' && (
                              <div style={{ marginBottom: '5px' }}>
                                <strong>Contact:</strong> {organizationApi.formatTelecomString(organization)}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Requester Information */}
                        {task.requester?.agent?.display && (
                          <div style={{ fontSize: '13px', color: '#666', marginTop: '8px' }}>
                            <strong>Requested by:</strong> {task.requester.agent.display}
                          </div>
                        )}

                        {/* Created Date */}
                        {task.authoredOn && (
                          <div style={{ fontSize: '13px', color: '#666', marginTop: '5px' }}>
                            <strong>Created:</strong> {new Date(task.authoredOn).toLocaleDateString('nl-NL', {
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </div>
                        )}

                        {/* Task ID */}
                        {task.id && (
                          <div
                            onClick={() => setExpandedTaskJson(expandedTaskJson === task.id ? null : task.id)}
                            style={{
                              fontSize: '12px',
                              color: '#2563eb',
                              marginTop: '5px',
                              cursor: 'pointer',
                              padding: '4px 8px',
                              backgroundColor: '#f0f4ff',
                              borderRadius: '4px',
                              display: 'inline-block',
                              transition: 'all 0.2s'
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.backgroundColor = '#dbeafe';
                              e.currentTarget.style.textDecoration = 'underline';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.backgroundColor = '#f0f4ff';
                              e.currentTarget.style.textDecoration = 'none';
                            }}
                          >
                            Task ID: {task.id} {expandedTaskJson === task.id ? '▼' : '▶'}
                          </div>
                        )}

                        {/* Task JSON Display */}
                        {expandedTaskJson === task.id && (
                          <div style={{ marginTop: '10px', backgroundColor: '#f8f9fa', borderRadius: '4px', padding: '10px' }}>
                            <div style={{ fontSize: '13px', fontWeight: 'bold', marginBottom: '8px', color: '#333' }}>
                              Task JSON:
                            </div>
                            <pre style={{
                              backgroundColor: '#2d2d2d',
                              color: '#f8f8f2',
                              padding: '12px',
                              borderRadius: '4px',
                              fontSize: '12px',
                              overflow: 'auto',
                              maxHeight: '400px',
                              margin: 0,
                              fontFamily: 'Monaco, Consolas, "Courier New", monospace'
                            }}>
                              {JSON.stringify(task, null, 2)}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            )}
          </div>

          {/* Right side - openEHR Compositions - Only visible on sender side */}
          {activeServer === 'sender' && (
          <div className="patient-resources-section">
            {/*<div className="section-header">*/}
            {/*  /!*<h3>📄 openEHR ACP Compositions</h3>*!/*/}
            {/*</div>*/}

            {compositionsLoading ? (
              <div className="loading-container">
                <div className="spinner"></div>
                <p>Loading compositions...</p>
              </div>
            ) : compositionsError ? (
              <div className="error-message" style={{ marginTop: '10px' }}>
                <strong>{missingEhrId ? 'Missing EHR ID' : 'Error loading compositions'}</strong>
                <p>{compositionsError}</p>
                {missingEhrId ? (
                  <button
                    onClick={generateEhrId}
                    className="button"
                    style={{ marginTop: '10px', backgroundColor: '#28a745', borderColor: '#28a745' }}
                    disabled={generatingEhrId}
                  >
                    {generatingEhrId ? 'Generating EHR ID...' : 'Generate EHR ID'}
                  </button>
                ) : (
                  <button onClick={loadCompositions} className="button" style={{ marginTop: '10px' }}>
                    Retry
                  </button>
                )}
              </div>
            ) : compositions.length === 0 ? (
              <div className="empty-state" style={{ marginTop: '20px', textAlign: 'center', color: '#666' }}>
                <p>No compositions found</p>
                <button
                  onClick={generateComposition}
                  className="button"
                  style={{ marginTop: '15px', backgroundColor: '#28a745', borderColor: '#28a745' }}
                  disabled={generatingComposition}
                >
                  {generatingComposition ? 'Generating Composition...' : 'Generate a Composition'}
                </button>
              </div>
            ) : (
              <div>
                {compositions.map((composition, idx) => {
                  const isExpanded = expandedCompositions[composition.uid];
                  const details = compositionDetails[composition.uid];

                  return (
                    <div key={composition.uid || idx} className="composition-card">
                      <div
                        className="composition-header"
                        onClick={() => toggleCompositionExpand(composition.uid)}
                        style={{ cursor: 'pointer', userSelect: 'none' }}
                      >
                        <h4>
                          <span style={{ marginRight: '8px' }}>{isExpanded ? '▼' : '▶'}</span>
                          {composition.name}
                        </h4>
                        <span className="composition-time">
                          {openEhrApi.formatDate(composition.time)}
                        </span>
                      </div>
                      <div className="composition-details">
                        <div className="composition-field">
                          <span className="field-label">Source:</span>
                          <span className="field-value">EHRBase ({process.env.REACT_APP_OPENEHR_BASE_URL})</span>
                        </div>
                        <div className="composition-field">
                          <span className="field-label">Template:</span>
                          <span className="field-value">{openEhrApi.getTemplateName(composition.templateId)}</span>
                        </div>
                        <div className="composition-field">
                          <span className="field-label">Composer:</span>
                          <span className="field-value">{composition.composer}</span>
                        </div>
                        <div className="composition-field">
                          <span className="field-label">UID:</span>
                          <span className="field-value composition-uid">{composition.uid}</span>
                        </div>
                      </div>

                      {isExpanded && (
                        <div style={{ marginTop: '15px', paddingTop: '15px', borderTop: '1px solid #e0e0e0' }}>
                          {!details ? (
                            <div style={{ textAlign: 'center', padding: '20px', color: '#666' }}>
                              <div className="spinner" style={{ margin: '0 auto 10px' }}></div>
                              <p>Loading composition details...</p>
                            </div>
                          ) : details.error ? (
                            <div className="error-message">
                              <strong>Error loading details</strong>
                              <p>{details.error}</p>
                            </div>
                          ) : details.sections && details.sections.length > 0 ? (
                            <div className="composition-sections">
                              {details.sections.map((section, sectionIdx) => (
                                <div key={sectionIdx} className="composition-section" style={{
                                  marginBottom: '20px',
                                  padding: '15px',
                                  backgroundColor: '#f8f9fa',
                                  borderRadius: '8px',
                                  border: '1px solid #dee2e6'
                                }}>
                                  <h5 style={{
                                    marginTop: 0,
                                    marginBottom: '15px',
                                    color: '#495057',
                                    fontSize: '16px',
                                    fontWeight: '600',
                                    borderBottom: '2px solid #007bff',
                                    paddingBottom: '8px'
                                  }}>
                                    {section.name}
                                  </h5>
                                  {section.items.map((item, itemIdx) => (
                                    <div key={itemIdx} style={{
                                      marginBottom: '15px',
                                      padding: '12px',
                                      backgroundColor: '#ffffff',
                                      borderRadius: '6px',
                                      border: '1px solid #e0e0e0'
                                    }}>
                                      <div style={{
                                        fontSize: '14px',
                                        fontWeight: '600',
                                        color: '#333',
                                        marginBottom: '10px',
                                        paddingBottom: '6px',
                                        borderBottom: '1px solid #f0f0f0'
                                      }}>
                                        {item.name}
                                      </div>
                                      {item.fields.map((field, fieldIdx) => (
                                        <div key={fieldIdx} style={{ marginBottom: '8px' }}>
                                          {field.type === 'field' ? (
                                            <div style={{
                                              display: 'grid',
                                              gridTemplateColumns: '200px 1fr',
                                              gap: '10px',
                                              fontSize: '13px',
                                              padding: '6px 0'
                                            }}>
                                              <span style={{ color: '#666', fontWeight: '500' }}>{field.name}:</span>
                                              <span style={{ color: '#333' }}>{field.value}</span>
                                            </div>
                                          ) : field.type === 'cluster' && Array.isArray(field.value) ? (
                                            <div style={{ marginBottom: '8px' }}>
                                              <div style={{
                                                fontSize: '13px',
                                                fontWeight: '600',
                                                color: '#555',
                                                marginBottom: '6px'
                                              }}>
                                                {field.name}
                                              </div>
                                              <div style={{ paddingLeft: '15px' }}>
                                                {field.value.map((subField, subIdx) => (
                                                  <div key={subIdx} style={{
                                                    display: 'grid',
                                                    gridTemplateColumns: '180px 1fr',
                                                    gap: '10px',
                                                    fontSize: '13px',
                                                    padding: '4px 0'
                                                  }}>
                                                    <span style={{ color: '#666' }}>{subField.name}:</span>
                                                    <span style={{ color: '#333' }}>{subField.value}</span>
                                                  </div>
                                                ))}
                                              </div>
                                            </div>
                                          ) : null}
                                        </div>
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div style={{ textAlign: 'center', padding: '20px', color: '#666' }}>
                              <p>No detailed content available</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          )}

          {/* Receiver Side - FHIR Resources Viewer */}
          {activeServer === 'receiver' && (
          <div className="patient-resources-section">
            <div className="card">
              <h2 style={{ marginTop: 0, marginBottom: '15px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span>📋 Care Planning Documents (FHIR)</span>
              </h2>

              {fhirResourcesLoading ? (
                <div className="loading-container">
                  <div className="spinner"></div>
                  <p>Loading FHIR resources...</p>
                </div>
              ) : fhirResourcesError ? (
                <div className="error-message">
                  <strong>Error loading FHIR resources</strong>
                  <p>{fhirResourcesError}</p>
                  <button onClick={loadFhirResources} className="button" style={{ marginTop: '10px' }}>
                    Retry
                  </button>
                </div>
              ) : (
                <>
                  {/* Consent Resources (Treatment Directives) */}
                  {fhirResources.consents && fhirResources.consents.length > 0 ? (
                    <div style={{ marginBottom: '20px' }}>
                      <h3 style={{ fontSize: '16px', marginBottom: '15px', color: '#1f2937', borderBottom: '2px solid #e5e7eb', paddingBottom: '8px' }}>
                        🩺 Treatment Directives ({fhirResources.consents.length})
                      </h3>

                      {fhirResources.consents.map((consent, idx) => {
                        const formatted = fhirResourcesApi.formatConsent(consent);
                        const isExpanded = expandedConsents[consent.id || idx];

                        return (
                          <div key={consent.id || idx} style={{
                            backgroundColor: '#ffffff',
                            border: '1px solid #e5e7eb',
                            borderRadius: '8px',
                            padding: '16px',
                            marginBottom: '12px',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.1)'
                          }}>
                            {/* Consent Header */}
                            <div style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'start',
                              marginBottom: '12px'
                            }}>
                              <div style={{ flex: 1 }}>
                                <div style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '10px',
                                  marginBottom: '8px'
                                }}>
                                  <span style={{
                                    padding: '4px 12px',
                                    backgroundColor: formatted.status === 'active' ? '#10b981' : '#6b7280',
                                    color: 'white',
                                    borderRadius: '12px',
                                    fontSize: '12px',
                                    fontWeight: '600',
                                    textTransform: 'uppercase'
                                  }}>
                                    {formatted.status}
                                  </span>
                                  <span style={{
                                    padding: '4px 12px',
                                    backgroundColor: formatted.provisionType === 'deny' ? '#ef4444' : '#3b82f6',
                                    color: 'white',
                                    borderRadius: '12px',
                                    fontSize: '12px',
                                    fontWeight: '600'
                                  }}>
                                    {formatted.provisionType === 'deny' ? '🚫 Do NOT perform' : '✓ May perform'}
                                  </span>
                                </div>

                                <div style={{ fontSize: '15px', fontWeight: '600', color: '#1f2937', marginBottom: '4px' }}>
                                  {formatted.provisionCode}
                                </div>

                                {formatted.dateTime !== '-' && (
                                  <div style={{ fontSize: '13px', color: '#6b7280' }}>
                                    📅 {new Date(formatted.dateTime).toLocaleDateString('nl-NL', {
                                      year: 'numeric',
                                      month: 'long',
                                      day: 'numeric'
                                    })}
                                  </div>
                                )}
                              </div>

                              <button
                                onClick={() => setExpandedConsents(prev => ({ ...prev, [consent.id || idx]: !isExpanded }))}
                                style={{
                                  padding: '6px 12px',
                                  backgroundColor: '#f3f4f6',
                                  border: '1px solid #d1d5db',
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  fontSize: '13px',
                                  fontWeight: '500',
                                  color: '#374151',
                                  transition: 'all 0.2s'
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#e5e7eb'}
                                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#f3f4f6'}
                              >
                                {isExpanded ? '▼ Hide Details' : '▶ Show Details'}
                              </button>
                            </div>

                            {/* Consent Details (Expanded) */}
                            {isExpanded && (
                              <div style={{
                                marginTop: '16px',
                                paddingTop: '16px',
                                borderTop: '1px solid #e5e7eb'
                              }}>
                                <div style={{ display: 'grid', gap: '12px' }}>
                                  {formatted.scope !== '-' && (
                                    <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: '10px', fontSize: '14px' }}>
                                      <span style={{ color: '#6b7280', fontWeight: '500' }}>Scope:</span>
                                      <span style={{ color: '#1f2937' }}>{formatted.scope}</span>
                                    </div>
                                  )}

                                  {formatted.category !== '-' && (
                                    <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: '10px', fontSize: '14px' }}>
                                      <span style={{ color: '#6b7280', fontWeight: '500' }}>Category:</span>
                                      <span style={{ color: '#1f2937' }}>{formatted.category}</span>
                                    </div>
                                  )}

                                  {formatted.actors && formatted.actors.length > 0 && (
                                    <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: '10px', fontSize: '14px' }}>
                                      <span style={{ color: '#6b7280', fontWeight: '500' }}>Actors:</span>
                                      <div>
                                        {formatted.actors.map((actor, actorIdx) => (
                                          <div key={actorIdx} style={{ marginBottom: '4px' }}>
                                            <span style={{ fontWeight: '500' }}>
                                              {actor.role?.coding?.[0]?.display || 'Unknown role'}:
                                            </span>{' '}
                                            {actor.reference?.reference || 'Unknown'}
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  {/* Raw JSON Toggle */}
                                  <details style={{ marginTop: '12px' }}>
                                    <summary style={{
                                      cursor: 'pointer',
                                      padding: '8px 12px',
                                      backgroundColor: '#f9fafb',
                                      borderRadius: '6px',
                                      fontSize: '13px',
                                      fontWeight: '500',
                                      color: '#374151',
                                      userSelect: 'none'
                                    }}>
                                      View Raw FHIR JSON
                                    </summary>
                                    <pre style={{
                                      marginTop: '12px',
                                      padding: '12px',
                                      backgroundColor: '#1f2937',
                                      color: '#f9fafb',
                                      borderRadius: '6px',
                                      fontSize: '12px',
                                      overflow: 'auto',
                                      maxHeight: '400px',
                                      fontFamily: 'Monaco, Consolas, "Courier New", monospace'
                                    }}>
                                      {JSON.stringify(formatted.raw, null, 2)}
                                    </pre>
                                  </details>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="empty-state" style={{ padding: '40px', textAlign: 'center' }}>
                      <p style={{ fontSize: '16px', color: '#6b7280' }}>No treatment directives found for this patient</p>
                      <button onClick={loadFhirResources} className="button button-secondary" style={{ marginTop: '12px' }}>
                        🔄 Refresh
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
          )}
        </div>

        {/* eOverdracht Modal */}
        {showEOverdrachtModal && (
          <div className="modal-overlay" onClick={handleCloseModal}>
            <div className="modal" style={{ maxWidth: '1000px' }} onClick={(e) => e.stopPropagation()}>
              {eOverdrachtStep === 'services' ? (
                <>
                  <h3 style={{ marginTop: 0 }}>Select Healthcare Service</h3>

                  {/* Service Filter */}
                  <div style={{ marginTop: '15px', marginBottom: '15px' }}>
                    <input
                      type="text"
                      placeholder="Filter by service name..."
                      value={serviceFilterText}
                      onChange={(e) => setServiceFilterText(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        fontSize: '14px',
                        border: '1px solid #ddd',
                        borderRadius: '4px',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <div style={{ marginTop: '20px' }}>
                    {healthcareServicesLoading ? (
                      <div className="loading-container" style={{ padding: '30px' }}>
                        <div className="spinner"></div>
                        <p>Loading healthcare services...</p>
                      </div>
                    ) : healthcareServicesError ? (
                      <div className="error-message">
                        <strong>Error loading healthcare services</strong>
                        <p>{healthcareServicesError}</p>
                      </div>
                    ) : (() => {
                      // Filter services by name
                      const filteredServices = groupedHealthcareServices.filter(group =>
                        group.name.toLowerCase().includes(serviceFilterText.toLowerCase())
                      );

                      return filteredServices.length === 0 ? (
                        <div className="empty-state" style={{ padding: '30px' }}>
                          <p>No healthcare services found matching "{serviceFilterText}"</p>
                        </div>
                      ) : (
                        <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                          <table className="resource-table">
                            <thead>
                              <tr>
                                <th>Service Name</th>
                                <th>Count</th>
                                <th>Type(s)</th>
                                <th>Status</th>
                                <th>Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filteredServices.map((group, idx) => {
                              const types = group.types !== '-' ? group.types.split(', ') : ['-'];

                              return (
                                <tr key={`${group.name}-${idx}`}>
                                  <td>
                                    <strong>{group.name}</strong>
                                  </td>
                                  <td>
                                    <span style={{ color: '#666', fontSize: '14px' }}>
                                      {group.count} {group.count === 1 ? 'service' : 'services'}
                                    </span>
                                  </td>
                                  <td style={{ fontSize: '13px' }}>
                                    {types.length > 1 ? (
                                      <ul style={{ margin: 0, paddingLeft: '20px', listStyle: 'disc' }}>
                                        {types.map((t, tidx) => (
                                          <li key={tidx}>{t}</li>
                                        ))}
                                      </ul>
                                    ) : (
                                      types[0]
                                    )}
                                  </td>
                                  <td>
                                    <span className={`status-badge ${group.hasActive ? 'status-active' : 'status-inactive'}`}>
                                      {group.hasActive ? 'Active' : 'Inactive'}
                                    </span>
                                  </td>
                                  <td>
                                    <button
                                      className="button"
                                      style={{ fontSize: '13px', padding: '6px 12px' }}
                                      onClick={() => handleServiceSelect(group)}
                                    >
                                      Select
                                    </button>
                                  </td>
                                </tr>
                              );
                              })}
                            </tbody>
                          </table>
                        </div>
                      );
                    })()}
                  </div>

                  <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={handleCloseModal}
                    >
                      Close
                    </button>
                  </div>
                </>
              ) : eOverdrachtStep === 'organizations' ? (
                <>
                  <h3 style={{ marginTop: 0 }}>
                    Select Organization
                    {selectedServiceGroup && (
                      <div style={{ fontSize: '14px', fontWeight: 'normal', color: '#666', marginTop: '8px' }}>
                        Service: {selectedServiceGroup.name}
                      </div>
                    )}
                  </h3>

                  <div style={{ marginTop: '20px' }}>
                    {organizationsLoading ? (
                      <div className="loading-container" style={{ padding: '30px' }}>
                        <div className="spinner"></div>
                        <p>Loading organizations...</p>
                      </div>
                    ) : organizationsError ? (
                      <div className="error-message">
                        <strong>Error loading organizations</strong>
                        <p>{organizationsError}</p>
                      </div>
                    ) : organizations.length === 0 ? (
                      <div className="empty-state" style={{ padding: '30px' }}>
                        <p>No organizations found for this service</p>
                      </div>
                    ) : (
                      <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                        <table className="resource-table">
                          <thead>
                            <tr>
                              <th>Name</th>
                              <th>URA</th>
                              <th>Type</th>
                              <th>Address</th>
                              <th>Contact</th>
                              <th>Status</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {organizations.map((org) => {
                              const ura = organizationApi.getURA(org);
                              const address = organizationApi.formatAddress(org);
                              const type = organizationApi.formatType(org);
                              const types = type !== '-' ? type.split(', ') : ['-'];
                              const telecom = organizationApi.formatTelecomString(org);

                              return (
                                <tr key={org.id}>
                                  <td>
                                    <strong>{organizationApi.formatName(org)}</strong>
                                  </td>
                                  <td>
                                    {ura ? (
                                      <span className="bsn-badge">{ura}</span>
                                    ) : (
                                      <span style={{ color: '#999' }}>-</span>
                                    )}
                                  </td>
                                  <td style={{ fontSize: '13px' }}>
                                    {types.length > 1 ? (
                                      <ul style={{ margin: 0, paddingLeft: '20px', listStyle: 'disc' }}>
                                        {types.map((t, idx) => (
                                          <li key={idx}>{t}</li>
                                        ))}
                                      </ul>
                                    ) : (
                                      types[0]
                                    )}
                                  </td>
                                  <td style={{ fontSize: '13px' }}>{address}</td>
                                  <td style={{ fontSize: '13px' }}>{telecom}</td>
                                  <td>
                                    <span className={`status-badge ${organizationApi.isActive(org) ? 'status-active' : 'status-inactive'}`}>
                                      {organizationApi.isActive(org) ? 'Active' : 'Inactive'}
                                    </span>
                                  </td>
                                  <td>
                                    <button
                                      className="button"
                                      style={{ fontSize: '13px', padding: '6px 12px' }}
                                      onClick={() => handleOrganizationSelect(org)}
                                    >
                                      Select
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={handleBackToServices}
                    >
                      ← Back to Services
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={handleCloseModal}
                    >
                      Close
                    </button>
                  </div>
                </>
              ) : eOverdrachtStep === 'departments' ? (
                <>
                  <h3 style={{ marginTop: 0 }}>
                    Select Department
                    {selectedOrganization && (
                      <div style={{ fontSize: '14px', fontWeight: 'normal', color: '#666', marginTop: '8px' }}>
                        Organization: {organizationApi.formatName(selectedOrganization)}
                      </div>
                    )}
                  </h3>

                  <div style={{ marginTop: '20px' }}>
                    {departmentsLoading ? (
                      <div className="loading-container" style={{ padding: '30px' }}>
                        <div className="spinner"></div>
                        <p>Loading departments...</p>
                      </div>
                    ) : departmentsError ? (
                      <div className="error-message">
                        <strong>Error loading departments</strong>
                        <p>{departmentsError}</p>
                      </div>
                    ) : departments.length === 0 ? (
                      <div className="empty-state" style={{ padding: '30px' }}>
                        <p>No departments found for this organization</p>
                      </div>
                    ) : (
                      <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                        <table className="resource-table">
                          <thead>
                            <tr>
                              <th>Department Name</th>
                              <th>URA</th>
                              <th>Type</th>
                              <th>Address</th>
                              <th>Contact</th>
                              <th>Status</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {departments.map((dept) => {
                              const ura = organizationApi.getURA(dept);
                              const address = organizationApi.formatAddress(dept);
                              const type = organizationApi.formatType(dept);
                              const types = type !== '-' ? type.split(', ') : ['-'];
                              const telecom = organizationApi.formatTelecomString(dept);

                              return (
                                <tr key={dept.id}>
                                  <td>
                                    <strong>{organizationApi.formatName(dept)}</strong>
                                  </td>
                                  <td>
                                    {ura ? (
                                      <span className="bsn-badge">{ura}</span>
                                    ) : (
                                      <span style={{ color: '#999' }}>-</span>
                                    )}
                                  </td>
                                  <td style={{ fontSize: '13px' }}>
                                    {types.length > 1 ? (
                                      <ul style={{ margin: 0, paddingLeft: '20px', listStyle: 'disc' }}>
                                        {types.map((t, idx) => (
                                          <li key={idx}>{t}</li>
                                        ))}
                                      </ul>
                                    ) : (
                                      types[0]
                                    )}
                                  </td>
                                  <td style={{ fontSize: '13px' }}>{address}</td>
                                  <td style={{ fontSize: '13px' }}>{telecom}</td>
                                  <td>
                                    <span className={`status-badge ${organizationApi.isActive(dept) ? 'status-active' : 'status-inactive'}`}>
                                      {organizationApi.isActive(dept) ? 'Active' : 'Inactive'}
                                    </span>
                                  </td>
                                  <td>
                                    <button
                                      className="button"
                                      style={{ fontSize: '13px', padding: '6px 12px' }}
                                      onClick={() => handleDepartmentSelect(dept)}
                                    >
                                      Select
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={handleBackToOrganizations}
                    >
                      ← Back to Organizations
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={handleCloseModal}
                    >
                      Close
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h3 style={{ marginTop: 0 }}>
                    Confirm eOverdracht Task Creation
                  </h3>

                  <div style={{ marginTop: '20px' }}>
                    <div style={{ padding: '20px', backgroundColor: '#f8f9fa', borderRadius: '8px', border: '1px solid #dee2e6' }}>
                      <h4 style={{ marginTop: 0, marginBottom: '20px', color: '#495057' }}>Summary</h4>

                      <div style={{ display: 'grid', gap: '15px' }}>
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: '600', color: '#6c757d', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '5px' }}>
                            Patient
                          </div>
                          <div style={{ fontSize: '15px', fontWeight: '500' }}>
                            {patientName}
                          </div>
                          <div style={{ fontSize: '13px', color: '#6c757d' }}>
                            ID: {patientId}
                          </div>
                        </div>

                        <div style={{ borderTop: '1px solid #dee2e6', paddingTop: '15px' }}>
                          <div style={{ fontSize: '12px', fontWeight: '600', color: '#6c757d', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '5px' }}>
                            Healthcare Service
                          </div>
                          <div style={{ fontSize: '15px', fontWeight: '500' }}>
                            {selectedServiceGroup?.name}
                          </div>
                        </div>

                        <div style={{ borderTop: '1px solid #dee2e6', paddingTop: '15px' }}>
                          <div style={{ fontSize: '12px', fontWeight: '600', color: '#6c757d', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '5px' }}>
                            Organization
                          </div>
                          <div style={{ fontSize: '15px', fontWeight: '500' }}>
                            {selectedOrganization && organizationApi.formatName(selectedOrganization)}
                          </div>
                          {selectedOrganization && organizationApi.getURA(selectedOrganization) && (
                            <div style={{ fontSize: '13px', color: '#6c757d' }}>
                              URA: {organizationApi.getURA(selectedOrganization)}
                            </div>
                          )}
                        </div>

                        <div style={{ borderTop: '1px solid #dee2e6', paddingTop: '15px' }}>
                          <div style={{ fontSize: '12px', fontWeight: '600', color: '#6c757d', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '5px' }}>
                            Department
                          </div>
                          <div style={{ fontSize: '15px', fontWeight: '500' }}>
                            {selectedDepartment && organizationApi.formatName(selectedDepartment)}
                          </div>
                          {selectedDepartment && organizationApi.getURA(selectedDepartment) && (
                            <div style={{ fontSize: '13px', color: '#6c757d' }}>
                              URA: {organizationApi.getURA(selectedDepartment)}
                            </div>
                          )}
                          {selectedDepartment && (
                            <div style={{ fontSize: '13px', color: '#6c757d', marginTop: '5px' }}>
                              {organizationApi.formatAddress(selectedDepartment)}
                            </div>
                          )}
                        </div>

                        <div style={{ borderTop: '1px solid #dee2e6', paddingTop: '15px' }}>
                          <div style={{ fontSize: '12px', fontWeight: '600', color: '#6c757d', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '5px' }}>
                            Requested By
                          </div>
                          <div style={{ fontSize: '15px', fontWeight: '500' }}>
                            {user?.profile?.name || user?.profile?.email || 'Unknown User'}
                          </div>
                        </div>
                      </div>

                      <div style={{ marginTop: '20px', padding: '15px', backgroundColor: '#fff3cd', border: '1px solid #ffc107', borderRadius: '6px' }}>
                        <div style={{ fontSize: '14px', color: '#856404' }}>
                          <>
                            <strong>Note:</strong> By confirming, an eOverdracht Task will be created with status "in-progress" for the care handover process.
                          </>
                        </div>
                      </div>
                    </div>

                    {/* Task creation feedback */}
                    {taskSuccess && (
                      <div style={{ marginTop: '20px', padding: '15px', backgroundColor: '#d4edda', border: '1px solid #c3e6cb', borderRadius: '8px', color: '#155724' }}>
                        <strong>Success!</strong>
                        eOverdracht flow has been finalized successfully. Closing...
                      </div>
                    )}

                    {taskError && (
                      <div className="error-message" style={{ marginTop: '20px' }}>
                        <strong>Error creating Task</strong>
                        <p>{taskError}</p>
                      </div>
                    )}
                  </div>

                  <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={handleBackToDepartments}
                      disabled={taskCreating}
                    >
                      ← Back to {departments.length === 0 ? 'Organizations' : 'Departments'}
                    </button>
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={handleCloseModal}
                        disabled={taskCreating}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="button"
                        onClick={() => handleConfirmTask()}
                        disabled={taskCreating || (taskSuccess)}
                        style={{
                          backgroundColor: (taskCreating || (taskSuccess && contextLaunchEndpoint)) ? '#6c757d' : '#28a745',
                          borderColor: (taskCreating || (taskSuccess && contextLaunchEndpoint)) ? '#6c757d' : '#28a745'
                        }}
                      >
                        {taskCreating ? 'Creating Task...' : 'Confirm & Create'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default PatientPage;

