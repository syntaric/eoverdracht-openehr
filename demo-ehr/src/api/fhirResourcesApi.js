import {headers} from "./fhir";
import {config as defaultConfig} from "../config";

const getConfig = () => {
    // Try to get config from window context (set by ServerContext)
    if (window.__APP_CONFIG__) {
        return window.__APP_CONFIG__;
    }
    // Fallback to default config with fhirBaseURL defaulting to senderFhirBaseURL
    return {
        ...defaultConfig,
        fhirBaseURL: defaultConfig.senderFhirBaseURL
    };
};

export const fhirResourcesApi = {
    /**
     * Fetch all FHIR resources for a patient (Consent, etc.)
     * @param {string} patientId - Patient ID or BSN
     * @returns {Promise<Object>} Object with resources grouped by type
     */
    async getPatientResources(patientId) {
        const config = getConfig();
        const resources = {
            consents: [],
            practitioners: [],
            practitionerRoles: [],
            // Add more resource types as needed
        };

        try {
            // Fetch Consent resources
            const consentResponse = await fetch(`${config.fhirBaseURL}/Consent?patient=${patientId}`, {
                method: 'GET',
                headers,
            });

            if (consentResponse.ok) {
                const consentBundle = await consentResponse.json();
                resources.consents = (consentBundle.entry || [])
                    .map(entry => entry.resource)
                    .filter(r => r.resourceType === 'Consent');
            }
        } catch (err) {
            console.error('Error fetching Consent resources:', err);
        }

        return resources;
    },

    /**
     * Search for Consent resources by patient BSN
     * @param {string} bsn - Patient BSN
     * @returns {Promise<Array>} Array of Consent resources
     */
    async searchConsentByBSN(bsn) {
        if (!bsn || bsn.trim() === '') {
            return [];
        }

        try {
            const config = getConfig();
            const searchUrl = `${config.fhirBaseURL}/Consent?patient.identifier=http://fhir.nl/fhir/NamingSystem/bsn|${encodeURIComponent(bsn.trim())}`;
            const response = await fetch(searchUrl, {
                method: 'GET',
                headers,
            });

            if (!response.ok) {
                throw new Error(`Failed to search Consent by BSN: ${response.statusText}`);
            }

            const bundle = await response.json();

            if (bundle.resourceType !== 'Bundle') {
                throw new Error('Invalid response: expected a Bundle');
            }

            return (bundle.entry || [])
                .map(entry => entry.resource)
                .filter(r => r.resourceType === 'Consent');
        } catch (error) {
            console.error('Error searching Consent by BSN:', error);
            throw error;
        }
    },

    /**
     * Format a Consent resource for display
     * @param {Object} consent - FHIR Consent resource
     * @returns {Object} Formatted consent data
     */
    formatConsent(consent) {
        const getDisplay = (codeable) => {
            if (!codeable) return '-';
            if (codeable.text) return codeable.text;
            if (codeable.coding && codeable.coding.length > 0) {
                return codeable.coding[0].display || codeable.coding[0].code || '-';
            }
            return '-';
        };

        return {
            id: consent.id,
            status: consent.status || '-',
            scope: getDisplay(consent.scope),
            category: consent.category && consent.category.length > 0
                ? consent.category.map(cat => getDisplay(cat)).join(', ')
                : '-',
            dateTime: consent.dateTime || '-',
            provisionType: consent.provision?.type || '-',
            provisionCode: consent.provision?.code && consent.provision.code.length > 0
                ? consent.provision.code.map(code => getDisplay(code)).join(', ')
                : '-',
            actors: consent.provision?.actor || [],
            raw: consent
        };
    }
};
