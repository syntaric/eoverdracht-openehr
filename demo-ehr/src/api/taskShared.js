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

export const taskShared = {
    async deleteTask(taskId) {
        const config = getConfig();
        // Delete a Task from the STU3 server
        const url = `${config.fhirBaseURL}/Task/${taskId}`;
        const res = await fetch(url, {
            method: 'DELETE',
            headers: headers
        });

        if (!res.ok) {
            console.error(`Failed to delete task ${taskId}: ${res.statusText}`);
            // Don't throw - deletion failure shouldn't block error handling
        }

        console.log('Task deleted:', taskId);
    }
};
