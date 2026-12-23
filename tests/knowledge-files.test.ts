import { describe,expect,it } from 'vitest'
import { fileSize, knowledgeFileLimit, validateKnowledgeFile } from '../src/knowledge-files'

describe('knowledge repository upload validation',()=>{
  it('normalizes known file extensions even when the browser has no useful MIME type',()=>{
    expect(validateKnowledgeFile({name:'Training.DOCX',size:2048})).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    expect(validateKnowledgeFile({name:'notes.pdf',size:knowledgeFileLimit})).toBe('application/pdf')
  })
  it('rejects empty and oversized uploads',()=>{
    for (const size of [0,knowledgeFileLimit+1]) expect(()=>validateKnowledgeFile({name:'notes.pdf',size})).toThrow(/20 MB/)
  })
  it('rejects executable, active web content, macro-enabled documents and misleading double extensions',()=>{
    for (const name of ['file.exe','page.html','notes.pdf.exe','training.docm','script.svg','no-extension']) {
      expect(()=>validateKnowledgeFile({name,size:10})).toThrow(/Choose a PDF/)
    }
  })
  it('rejects unsafe names and names too long for persisted metadata',()=>{
    for (const name of ['../file.pdf','folder\\file.pdf','line\n.pdf','a'.repeat(180)+'.pdf']) {
      expect(()=>validateKnowledgeFile({name,size:10})).toThrow(/file name/)
    }
  })
  it('formats file sizes for resource cards',()=>{
    expect(fileSize(5)).toBe('1 KB')
    expect(fileSize(1024*1024)).toBe('1.0 MB')
  })
})
