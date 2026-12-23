export const knowledgeBucket='cias-knowledge'
export const knowledgeFileLimit=20*1024*1024
export const knowledgeTypes:Record<string,string>={
  pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt:'application/vnd.ms-powerpoint',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt:'text/plain',csv:'text/csv',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',
}
export const knowledgeAccept=Object.keys(knowledgeTypes).map(extension=>'.'+extension).join(',')
export interface KnowledgeFile {
  id:string;author_id:string;title:string;description:string;file_name:string;file_size:number;mime_type:string;object_path:string
  created_at:string;published_at:string|null;archived_at:string|null
}
export interface KnowledgeAcknowledgement {file_id:string;user_id:string;acknowledged_at:string}
export function validateKnowledgeFile(file:Pick<File,'name'|'size'>) {
  if (!file.name || file.name.length>180 || /[/\\\u0000-\u001f]/.test(file.name)) throw new Error('Use a file name of at most 180 characters without slashes or control characters.')
  const mime=knowledgeTypes[file.name.split('.').at(-1)?.toLowerCase() ?? '']
  if (!mime) throw new Error('Choose a PDF, Word, Excel, PowerPoint, text, CSV, JPG or PNG file.')
  if (file.size<1 || file.size>knowledgeFileLimit) throw new Error('Choose a nonempty file no larger than 20 MB.')
  return mime
}
export function fileSize(bytes:number) {
  return bytes<1024*1024 ? `${Math.max(1,Math.ceil(bytes/1024))} KB` : `${(bytes/(1024*1024)).toFixed(1)} MB`
}
