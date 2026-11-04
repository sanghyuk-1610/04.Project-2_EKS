package com.hyuk.demo.service;

// GitHub Actions 실행, ArgoCD Sync 요청 실패를 Controller까지 전달하기 위한 예외
// 실패를 200 + {"error":...} 로 내려보내면 프론트 catch에 걸리지 않아
// 버튼을 눌러도 아무 반응이 없는 것처럼 보임 -> 예외로 던져 502로 응답한다.
public class PipelineException extends RuntimeException {
    public PipelineException(String message, Throwable cause) {
        super(message, cause);
    }
}
