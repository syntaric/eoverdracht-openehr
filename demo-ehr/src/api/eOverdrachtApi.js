import {headers, headersWithContentType} from "./fhir";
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

export const eOverdrachtApi = {
    async getEOverdrachtTasks(patientId) {
        const config = getConfig();
        // Query Tasks by code (308292007 = "Overdracht van zorg") from STU3 server
        const url = `${config.fhirBaseURL}/Task?code=308292007${patientId ? `&patient=Patient/${patientId}` : ''}`;
        const res = await fetch(url, {headers});
        if (!res.ok) throw new Error('Get Tasks failed: ' + res.statusText);
        const bundle = await res.json();
        const tasks = (bundle.entry || []).map(e => e.resource).filter(r => r.resourceType === 'Task');

        // Filter by patient reference if provided
        if (patientId) {
            return tasks.filter(task => {
                if (!task.for || !task.for.reference) return false;
                const ref = task.for.reference;
                const id = ref.includes('/') ? ref.split('/').pop() : ref;
                return id === patientId;
            });
        }

        return tasks;
    },

    async createEOverdrachtTask(patientBsn, patientId, patientName, userId, userName, departmentOrgId, departmentOrgName, compositionId) {
        const config = getConfig();
        // Create eOverdracht Task
        const task = {
            resourceType: "Task",
            meta: {
                profile: [
                    "http://nictiz.nl/fhir/StructureDefinition/eOverdracht-Task"
                ]
            },
            status: "in-progress",
            intent: "order",
            code: {
                coding: [
                    {
                        system: "http://snomed.info/sct",
                        code: "308292007",
                        display: "Overdracht van zorg"
                    }
                ]
            },
            for: {
                identifier: {
                    system: "http://fhir.nl/fhir/NamingSystem/bsn",
                    value: patientBsn
                },
                reference: "Patient/" + patientId,
                display: patientName
            },
            owner: {
                reference: `${config.mcsdQueryBaseURL}/Organization/${departmentOrgId}`,
                display: departmentOrgName
            },
            input: [
                {
                    type: {
                        coding: [
                            {
                                system: "http://snomed.info/sct",
                                code: "11171000146100",
                                display: "verslag van verpleegkundige overdracht"
                            }
                        ]
                    },
                    valueReference: {
                        reference: compositionId ? `Composition/${compositionId}` : `Composition/placeholder`,
                        display: `Overdrachtsbericht ${patientName}`
                    }
                }
            ]
        };

        const url = `${config.fhirBaseURL}/Task`;
        const res = await fetch(url, {
            method: 'POST',
            headers: headersWithContentType,
            body: JSON.stringify(task)
        });

        if (!res.ok) {
            const errorText = await res.text();
            throw new Error(`Create Task failed: ${res.statusText} - ${errorText}`);
        }

        return await res.json();
    },

    async notifyReceivingParty(task, endpoint) {
        // Send notification to receiving party's endpoint
        if (!endpoint || !endpoint.address) {
            throw new Error('Invalid endpoint: no address found');
        }

        console.log('Notifying receiving party at endpoint:', endpoint.address);

        const url = '/api/dynamic-proxy/Task/';
        const headers = {
            ...headersWithContentType,
            'X-Target-URL': endpoint.address
        };

        // POST the task to the endpoint address
        const res = await fetch(url + task.id, {
            method: 'POST',
            headers: headers
        });

        if (!res.ok) {
            const errorText = await res.text();
            throw new Error(`Notification failed: ${res.statusText} - ${errorText}`);
        }

        return await res.json();
    }
};
