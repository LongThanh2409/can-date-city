import { describe, expect, it } from 'vitest'
import { analyzeSaleNote, saleOrderNumbers } from './noteEmphasis'

// Bold stretches of the note: an SO inside a bold clause is its own run, but the stretch stays one piece.
const boldText = (note: string) => analyzeSaleNote(note).runs.reduce<string[]>((parts, run, index, runs) => {
  if (run.bold && runs[index - 1]?.bold) parts[parts.length - 1] += run.text
  else if (run.bold) parts.push(run.text)
  return parts
}, [])

describe('analyzeSaleNote', () => {
  it('không tô FIFO thường, kể cả điểm sỉ và ghi chú trống', () => {
    for (const note of ['ĐI FIFO', 'SỸ ĐI FIFO', 'đi fifo', '']) {
      expect(analyzeSaleNote(note)).toMatchObject({ emphasizeName:false, designatedPercents:[] })
      expect(boldText(note)).toEqual([])
    }
  })

  it('không tô mã không đi, kể cả khi câu có số', () => {
    for (const note of ['NAY K ĐI', 'K ĐI', 'nay không đi', 'K ĐI 61', 'NAY K ĐI DATE 70']) {
      expect(analyzeSaleNote(note)).toMatchObject({ emphasizeName:false, designatedPercents:[] })
      expect(boldText(note)).toEqual([])
    }
  })

  it('tô tên và câu đi nốt cận', () => {
    for (const note of ['ĐI NỐT CẬN', 'đi nốt cận', 'ĐỨC THÀNH ĐI NỐT CẬN', 'XUẤT NỐT CẬN', 'Đi nốt']) {
      expect(analyzeSaleNote(note).emphasizeName).toBe(true)
      expect(boldText(note)).toEqual([note])
    }
    expect(boldText('ĐI NỐT CẬN\nCÒN LẠI ĐI FIFO')).toEqual(['ĐI NỐT CẬN'])
  })

  it('chỉ tô phần số lượng của FIFO giới hạn', () => {
    for (const [note, quantity] of [['ĐI FIFO 5G','5G'],['ĐI FIFO 150G','150G'],['ĐI FIFO 30 gói','30 gói']]) {
      expect(analyzeSaleNote(note)).toMatchObject({ emphasizeName:false, designatedPercents:[] })
      expect(boldText(note)).toEqual([quantity])
    }
  })

  it('tô mệnh đề khách chỉ định date, giữ thường phần còn lại đi FIFO', () => {
    const note = 'AEON ĐI DATE 70%\nCÒN LẠI ĐI FIFO'
    expect(analyzeSaleNote(note)).toMatchObject({ emphasizeName:true, designatedPercents:[70] })
    expect(boldText(note)).toEqual(['AEON ĐI DATE 70%'])
    expect(analyzeSaleNote(note).runs.map((run) => run.text).join('')).toBe(note)
  })

  it('đọc đúng ghi chú nhiều nhóm khách của nem', () => {
    const note = 'AEON TO VÀ BHX ĐỒNG VĂN + QUẢNG NINH (6150G10797+6150G10800) ĐI DATE TRÊN 70\nCÁC AEON NHỎ CÒN LẠI, THÁI HƯNG ĐI DATE 65\nCÁC BHX CÒN LẠI ĐI DATE 67\nCÒN LẠI ĐI FIFO DATE 63'
    expect(analyzeSaleNote(note).designatedPercents.sort()).toEqual([63,65,67])
    expect(boldText(note)).toEqual(note.split('\n'))
  })

  it('tách mệnh đề còn lại sau dấu phẩy và đọc date đi trộn', () => {
    const note = 'AEON + 6150G11529 ĐI DATE 67, CÒN LẠI ĐI TRỘN DATE 54 VÀ 67 TẤT CẢ CÁC SO TỈ LỆ 50 - 50 (ĐI ĐƯỢC 105G DATE 54)'
    expect(analyzeSaleNote(note).designatedPercents.sort()).toEqual([54,67])
    expect(boldText(note).join('')).toBe(note.replace(', ',''))
  })

  it('giữ dấu phẩy giữa các khách trong cùng mệnh đề và tô số lượng còn lại', () => {
    const note = 'AEON , BIGC ĐI DATE 66%\nCÒN LẠI ĐI FIFO 1.879'
    expect(analyzeSaleNote(note).designatedPercents).toEqual([66])
    expect(boldText(note)).toEqual(['AEON , BIGC ĐI DATE 66%','1.879'])
  })

  it('hiểu % không có chữ DATE của nhóm còn lại', () => {
    const note = 'BIGC SO 6150G11093 + MEGA ĐI DATE 52%\nCÒN LẠI ĐI 61'
    expect(analyzeSaleNote(note).designatedPercents.sort()).toEqual([52,61])
    expect(boldText(note)).toEqual(note.split('\n'))
  })

  it('date dạng trên/từ là khoảng nên không chỉ định lô', () => {
    const note = 'THÁI HƯNG ĐI DATE TRÊN 70\nVIN + ĐỨC THÀNH ĐI DATE TRÊN 65%\nCÒN LẠI ĐI TỪ DATE 67'
    expect(analyzeSaleNote(note)).toMatchObject({ emphasizeName:true, designatedPercents:[] })
  })

  it('không đọc ngày, số gói hay mã SO thành %', () => {
    const note = 'Sót date 9/10 và 12/10 3goi ạ: ĐỨC THÀNH ĐI NỐT\nCÒN LẠI ĐI FIFO'
    expect(analyzeSaleNote(note)).toMatchObject({ emphasizeName:true, designatedPercents:[] })
    expect(boldText(note)).toEqual(['Sót date 9/10 và 12/10 3goi ạ: ĐỨC THÀNH ĐI NỐT'])
    expect(analyzeSaleNote('ĐI 105G').designatedPercents).toEqual([])
    expect(analyzeSaleNote('ĐI 1.310').designatedPercents).toEqual([])
    expect(analyzeSaleNote('SO 6150G11093').designatedPercents).toEqual([])
  })

  it('luôn tô đậm cả chuỗi SO, kể cả dòng không có date', () => {
    const note = 'BRG MÀ NOTE DATE 63 THÌ ĐI DATE 58\n(6150G77061+6150G77067+6150G77077+6150G77101+6150G77149)\nCÒN LẠI ĐI FIFO'
    expect(boldText(note)).toEqual(['BRG MÀ NOTE DATE 63 THÌ ĐI DATE 58', '6150G77061+6150G77067+6150G77077+6150G77101+6150G77149'])
    expect(analyzeSaleNote(note).runs.map((run) => run.text).join('')).toBe(note)
    expect(analyzeSaleNote(note).designatedPercents.sort()).toEqual([58,63])
    expect(analyzeSaleNote(note).runs.filter((run) => run.saleOrder).map((run) => run.text)).toEqual(['6150G77061+6150G77067+6150G77077+6150G77101+6150G77149'])
    expect(analyzeSaleNote('BIGC SO 6150G11093 + MEGA ĐI DATE 52%').runs).toEqual([
      { text:'BIGC SO ', bold:true },
      { text:'6150G11093', bold:true, saleOrder:true },
      { text:' + MEGA ĐI DATE 52%', bold:true },
    ])
  })

  it('tô đậm SO 9 và 10 ký tự, SO viết tắt và SO trong câu không đi', () => {
    expect(boldText('BHX 6150G74766+74771+74771 ĐI FIFO')).toEqual(['6150G74766+74771+74771'])
    expect(boldText('SO 2654A05289, 2554A0586 K ĐI')).toEqual(['2654A05289', '2554A0586'])
    expect(boldText('ĐI FIFO, so 6150g74766')).toEqual(['6150g74766'])
    expect(analyzeSaleNote('6150G74766+74771 ĐI FIFO')).toMatchObject({ emphasizeName:false, designatedPercents:[] })
  })

  it('đọc đủ SO, kể cả SO viết tắt', () => {
    expect(saleOrderNumbers('BHX 6150G74766+74771+74771 ĐI FIFO')).toEqual(['6150G74766','6150G74771','6150G74771'])
    expect(saleOrderNumbers('(2554A0586 + 0590) và 2654A05289')).toEqual(['2554A0586','2554A0590','2654A05289'])
    expect(saleOrderNumbers('6150G74766+771')).toEqual(['6150G74766','6150G74771'])
    expect(saleOrderNumbers('6150g74766+6150G74771')).toEqual(['6150G74766','6150G74771'])
  })

  it('không đọc số gói, %, ngày hay số dài thành SO', () => {
    expect(saleOrderNumbers('6150G74766+105G, 6150G74766 + 120 GÓI, 6150G74766+70%, 6150G74766+9/10')).toEqual(['6150G74766','6150G74766','6150G74766','6150G74766'])
    expect(saleOrderNumbers('2554A0586+74771')).toEqual(['2554A0586'])
    expect(saleOrderNumbers('ĐI FIFO 1.879 ĐI 105G DATE 9/10 16150G747661 6150G747')).toEqual([])
  })

  it('giữ nguyên toàn bộ nội dung ghi chú', () => {
    const note = 'ĐỨC THÀNH, FM ĐI DATE 40%\nCÒN LẠI ĐI 73'
    expect(analyzeSaleNote(note).runs.map((run) => run.text).join('')).toBe(note)
  })
})
