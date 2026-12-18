import { Body, Controller, Get, Inject, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service.js';
import { AUTH_SVC } from './auth.tokens.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(@Inject(AUTH_SVC) private readonly auth: AuthService) {}

  @Get('session')
  @ApiOperation({ summary: '当前账号与本机游客会话（含网关额度查询）' })
  session(@Query('probe') probe?: string) {
    return this.auth.session({ probeWallet: probe !== '0' });
  }

  @Post('send-code')
  @ApiOperation({ summary: '向账号网关请求发送邮箱验证码' })
  sendCode(@Body() body: Record<string, unknown>) {
    return this.auth.sendCode(body);
  }

  @Post('register')
  @ApiOperation({ summary: '用邮箱验证码注册并登录账号网关' })
  register(@Body() body: Record<string, unknown>) {
    return this.auth.register(body);
  }

  @Post('login')
  @ApiOperation({ summary: '账号密码登录' })
  login(@Body() body: Record<string, unknown>) {
    return this.auth.login(body);
  }

  @Post('redeem')
  @ApiOperation({ summary: '兑换激活码' })
  redeem(@Body() body: Record<string, unknown>) {
    return this.auth.redeem(body);
  }

  @Patch('profile')
  @ApiOperation({ summary: '更新显示昵称或网关地址' })
  updateProfile(@Body() body: Record<string, unknown>) {
    return this.auth.updateProfile(body);
  }

  @Post('guest')
  @ApiOperation({ summary: '以本机游客模式继续使用' })
  guest(@Body() body: Record<string, unknown>) {
    return this.auth.useGuest(body);
  }

  @Post('logout')
  @ApiOperation({ summary: '退出账号登录（保留全部本地项目）' })
  logout() {
    return this.auth.logout();
  }
}
