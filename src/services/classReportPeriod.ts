import { formatDateVN } from '../utils/schoolWeeks';

export function classReportMonthRange(month: string, today: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > today.slice(0, 7)) return null;
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return {
    start: `${month}-01`,
    end: month === today.slice(0, 7) ? today : `${month}-${lastDay}`,
  };
}

export function classReportBody(

  attendance: { totalStudents: number; avgPresent: number; avgAbsent: number; presentRate: number;
    dayByDay: Array<{ date: string; present: number; absent: number }> },
  boarding: { totalBoarding: number; totalMeals: number; totalBreakfast: number; totalLunch: number; totalDinner: number; reportedDays: number },
  absent: Array<{ studentName: string; absentCount: number; reasons: string[] }>,
  notes: string[],
  recommendations: string[],
  strengths: string[] = [],
  challenges: string[] = [],
) {
  const days = attendance.dayByDay.length;
  const totalAbsent = attendance.dayByDay.reduce((sum, day) => sum + day.absent, 0);
  return [
    'I. SĨ SỐ VÀ CHUYÊN CẦN',
    `Sĩ số lớp: ${attendance.totalStudents} học sinh. Kỳ báo cáo có ${days} ngày có chỉ tiêu sĩ số hợp lệ.`,
    `Trung bình mỗi ngày có báo cáo: ${attendance.avgPresent} học sinh có mặt, ${attendance.avgAbsent} học sinh vắng. Tỷ lệ chuyên cần: ${attendance.presentRate}%. Tổng số lượt vắng ghi nhận: ${totalAbsent}.`,
    'Diễn biến theo ngày có báo cáo:',
    ...attendance.dayByDay.map(day => `- ${formatDateVN(day.date)}: Có mặt ${day.present}, vắng ${day.absent}.`),
    '',
    'II. HỌC SINH VẮNG HỌC',
    ...(absent.length ? absent.map(student => `- ${student.studentName}: ${student.absentCount} lượt; lý do: ${student.reasons.join(', ') || 'chưa ghi nhận'}.`)
      : ['Chưa có thông tin học sinh vắng theo tên trong kỳ.']),
    ...(absent.reduce((sum, student) => sum + student.absentCount, 0) !== totalAbsent
      ? ['Số lượt theo danh sách tên có thể chưa khớp với chỉ tiêu vắng. Cần đối chiếu báo cáo gốc.'] : []),
    '',
    'III. CÔNG TÁC BÁN TRÚ',
    `Số học sinh bán trú theo danh sách và báo cáo hiện có: ${boarding.totalBoarding}.`,
    boarding.reportedDays
      ? `Có ${boarding.reportedDays} ngày ghi nhận báo ăn. Tổng ${boarding.totalMeals} suất, gồm sáng ${boarding.totalBreakfast}, trưa ${boarding.totalLunch}, tối ${boarding.totalDinner}.`
      : 'Chưa có báo ăn đã gửi trong kỳ để tổng hợp số suất.',
    '',
    'IV. GHI NHẬN CỦA GIÁO VIÊN CHỦ NHIỆM',
    ...(notes.length ? notes.map(note => `- ${note}`) : ['Chưa có ghi chú GVCN trong các báo cáo đã gửi.']),
    '',
    'V. ĐÁNH GIÁ VÀ NHIỆM VỤ KỲ SAU',
    '1. Kết quả ghi nhận',
    ...(strengths.length ? strengths.map(item => `- ${item}`) : ['GVCN bổ sung kết quả đã xác nhận.']),
    '2. Khó khăn cần theo dõi',
    ...(challenges.length ? challenges.map(item => `- ${item}`) : ['GVCN bổ sung khó khăn có căn cứ, nếu có.']),
    '3. Nhiệm vụ kỳ sau',
    'Tiếp tục theo dõi sĩ số từng ngày, đối chiếu các trường hợp vắng và cập nhật đầy đủ báo ăn theo quy định của nhà trường.',
    '',
    'VI. ĐỀ XUẤT VỚI BAN GIÁM HIỆU',
    ...(recommendations.length ? recommendations.map(item => `- ${item}`) : ['GVCN bổ sung đề xuất sau khi đối chiếu số liệu và tình hình của lớp.']),
  ].join('\n');
}
