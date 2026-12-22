import { ACCEPTED_FILE_LABEL, MAX_FILE_SIZE_MB } from "./constants.js";
import { MAX_FILES_PER_DROP } from "./uploadQueue.js";

/** Turns react-dropzone's rejection codes into sentences a person understands. */
export function describeRejection(rejection) {
    const codes = rejection.errors.map((e) => e.code);
    if (codes.includes("file-too-large")) return `${rejection.file.name} is larger than ${MAX_FILE_SIZE_MB} MB.`;
    if (codes.includes("file-invalid-type")) return `${rejection.file.name} is not a supported file type (use ${ACCEPTED_FILE_LABEL}).`;
    if (codes.includes("too-many-files")) return `You can add up to ${MAX_FILES_PER_DROP} files at once. Add the rest in another batch.`;
    return `${rejection.file.name} could not be added.`;
}

