import React from 'react';

/**
 * 백엔드가 실제 API 대신 Mock 데이터를 반환했는지 판별
 *
 * 백엔드는 K8s, GitHub Actions, ArgoCD 연동에 실패하면 Mock으로 폴백하는데,
 * 표시가 없으면 화면만 보고는 실제 데이터인지 구분할 수 없다.
 * 응답에 mock=true 가 있을 때만 표시한다.
 *
 * data : 단일 객체 또는 배열 (배열이면 첫 항목의 mock 값을 본다)
 */
export function isMock(data) {
  if (!data) return false;
  if (Array.isArray(data)) return data.length > 0 && data[0]?.mock === true;
  return data.mock === true;
}

export default function MockBadge({ data }) {
  if (!isMock(data)) return null;
  return (
    <span
      className="tag tag-mock"
      title="실제 API에 연결하지 못해 예시 데이터를 보여줍니다. 로컬 실행이면 정상입니다."
      style={{ marginLeft: '8px' }}
    >
      Mock 데이터
    </span>
  );
}
